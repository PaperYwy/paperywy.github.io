(function () {
  'use strict';
  const { analyze, measure, RULES } = window.PaperYwy;
  const $ = (id) => document.getElementById(id);
  const TICK = 2;
  const MIN = 30;
  const MAX = 50000;
  const MAX_FILE = 20 * 1024 * 1024;
  const PRIVACY = '文章只在你的浏览器里处理，不会上传。';
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  const box = $('text');
  let running = false;
  let focused = null;
  let step = 0;

  const percent = (v) => (v ? v.toFixed(1) : '0');

  /* ---------- 输入 ---------- */

  function say(message, warn) {
    $('hint').textContent = message;
    $('hint').classList.toggle('warn', !!warn);
  }

  function refresh() {
    $('count').textContent = measure(box.value).count.toLocaleString('zh-CN') + ' 字';
    $('clear').hidden = !box.value;
  }

  function fill(text, message) {
    step++;
    $('result').hidden = true;
    $('run').textContent = '开始检测';
    box.value = text;
    box.scrollTop = 0;
    refresh();
    say(message || PRIVACY);
  }

  box.addEventListener('input', () => { refresh(); say(PRIVACY); });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); run(); }
  });
  $('clear').addEventListener('click', () => { reset(); });
  $('pick').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', (e) => { load(e.target.files[0]); e.target.value = ''; });
  $('sample').addEventListener('click', () => fill(SAMPLE, '已放入一篇示例文章，点“开始检测”看结果。'));

  const editor = $('editor');
  addEventListener('dragover', (e) => {
    if (![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault();
    editor.classList.add('drag');
  });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) editor.classList.remove('drag'); });
  addEventListener('drop', (e) => {
    editor.classList.remove('drag');
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    load(e.dataTransfer.files[0]);
  });

  /* ---------- 文件 ---------- */

  async function load(file) {
    if (!file) return;
    const ext = file.name.toLowerCase().split('.').pop();
    if (file.size > MAX_FILE) return say('文件超过 20 MB，请把正文复制过来。', true);
    if (ext === 'doc') return say('旧版 .doc 打不开，请在 Word 里另存为 .docx。', true);
    if (ext === 'pdf') return say('PDF 暂不支持，请把文字复制过来。', true);
    if (!['docx', 'txt', 'md'].includes(ext)) return say('只能导入 .docx、.txt 和 .md 文件。', true);
    try {
      const buffer = await file.arrayBuffer();
      const text = ext === 'docx' ? await readDocx(buffer) : decode(buffer);
      if (!text.trim()) return say('这个文件里没有读到文字。', true);
      fill(text.trim(), '已导入《' + file.name.replace(/\.[^.]+$/, '') + '》。');
    } catch (err) {
      say('这个文件读不出来，请把正文复制过来。', true);
    }
  }

  function decode(buffer) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
    catch (err) { return new TextDecoder('gb18030').decode(buffer); }
  }

  /* docx 是 zip：从中央目录找到 word/document.xml，解压后按段取字 */
  async function readDocx(buffer) {
    const v = new DataView(buffer);
    let end = v.byteLength - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('not a zip');
    let p = v.getUint32(end + 16, true);
    for (let n = v.getUint16(end + 10, true); n > 0; n--) {
      const method = v.getUint16(p + 10, true);
      const size = v.getUint32(p + 20, true);
      const nameLen = v.getUint16(p + 28, true);
      const skip = v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
      const at = v.getUint32(p + 42, true);
      const name = new TextDecoder().decode(new Uint8Array(buffer, p + 46, nameLen));
      if (name === 'word/document.xml') {
        const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
        const raw = new Uint8Array(buffer, from, size);
        const xml = method === 0
          ? new TextDecoder().decode(raw)
          : await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
        return docxText(xml);
      }
      p += 46 + nameLen + skip;
    }
    throw new Error('no document');
  }

  function docxText(xml) {
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const dom = new DOMParser().parseFromString(xml, 'application/xml');
    return [...dom.getElementsByTagNameNS(W, 'p')].map((par) =>
      [...par.getElementsByTagNameNS(W, '*')].map((n) =>
        n.localName === 't' ? n.textContent : n.localName === 'br' ? '\n' : n.localName === 'tab' && n.parentNode.localName === 'r' ? ' ' : ''
      ).join('')
    ).filter((t) => t.trim()).join('\n');
  }

  /* ---------- 检测 ---------- */

  $('run').addEventListener('click', run);

  async function run() {
    if (running) return;
    const count = measure(box.value).count;
    if (count < MIN) {
      say(count ? '文章太短，至少要 ' + MIN + ' 个字才算得准。' : '先粘贴或导入一篇文章。', true);
      box.focus();
      return;
    }
    if (count > MAX) return say('一次最多检测 5 万字，请分开检测。', true);

    running = true;
    const button = $('run');
    button.textContent = '正在检测';
    button.setAttribute('aria-disabled', 'true');
    $('progress').classList.add('on');
    say('正在逐句检查……');

    const result = analyze(box.value);
    await wait(calm.matches ? 0 : 900);

    show(result);
    button.textContent = '重新检测';
    button.removeAttribute('aria-disabled');
    $('progress').classList.remove('on');
    say(PRIVACY);
    running = false;
  }

  function verdict(r) {
    const places = r.findings.reduce((n, f) => n + f.hits.length, 0);
    const head = '全文 ' + r.count.toLocaleString('zh-CN') + ' 字，共 ' + r.sentences + ' 句。';
    if (!places) return head + '没有找到明显的 AI 写法。';
    return head + '标出 ' + places + ' 处' + (r.score < 5 ? '，都是小地方。' : '可以改的写法。');
  }

  function show(r) {
    const section = $('result');
    section.hidden = false;
    section.classList.remove('in');
    void section.offsetWidth;
    section.classList.add('in');

    $('verdict').textContent = verdict(r);
    $('scale').setAttribute('aria-label', 'AI 率 ' + percent(r.score) + '%');
    drawDoc(r);
    drawFinds(r);
    section.scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'start' });
    $('result-title').focus({ preventScroll: true });
    drawScore(r.score);
  }

  function drawScore(score) {
    const ticks = [...$('ticks').children];
    const needle = $('needle');
    const paint = (v) => {
      $('num').textContent = percent(v);
      ticks.forEach((t, i) => t.classList.toggle('on', v > 0 && i * TICK <= v));
    };
    const turn = ++step;
    const place = 'translateX(' + score + '%)';
    if (calm.matches) { needle.style.transform = place; return paint(score); }
    needle.style.transition = 'none';
    needle.style.transform = 'translateX(0)';
    paint(0);
    void needle.offsetWidth;
    needle.style.transition = '';
    setTimeout(() => {
      if (turn !== step) return;
      needle.style.transform = place;
      const began = performance.now();
      const tick = (now) => {
        if (turn !== step) return;
        const t = Math.min(1, Math.max(0, (now - began) / 900));
        paint(score * (1 - Math.pow(1 - t, 3)));
        if (t < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      setTimeout(() => { if (turn === step) paint(score); }, 1000);
    }, 350);
  }

  /* 把可能重叠的命中位置切成小段，每段记下它属于哪几条规则 */
  function drawDoc(r) {
    const doc = $('doc');
    doc.replaceChildren();
    doc.classList.remove('focus');
    focused = null;
    const hits = r.findings.flatMap((f) => f.hits.map(([a, b]) => ({ a, b, id: f.id })));
    const re = /[^\n]+/g;
    let m;
    while ((m = re.exec(r.text))) {
      const from = m.index;
      const to = from + m[0].length;
      if (!m[0].trim()) continue;
      const own = hits.filter((h) => h.a < to && h.b > from);
      const cuts = [...new Set([from, to, ...own.flatMap((h) => [Math.max(h.a, from), Math.min(h.b, to)])])].sort((x, y) => x - y);
      const par = el('p');
      for (let i = 0; i < cuts.length - 1; i++) {
        const piece = r.text.slice(cuts[i], cuts[i + 1]);
        const ids = [...new Set(own.filter((h) => h.a <= cuts[i] && h.b >= cuts[i + 1]).map((h) => h.id))];
        if (!ids.length) { par.append(piece); continue; }
        const mark = el('mark', '', piece);
        mark.dataset.ids = ids.join(' ');
        mark.title = ids.map((id) => RULES.find((q) => q.id === id).name).join('、');
        par.append(mark);
      }
      doc.append(par);
    }
  }

  function drawFinds(r) {
    const list = $('finds');
    list.replaceChildren();
    if (!r.findings.length) {
      list.append(el('li', 'none', '没有需要改的地方。'));
      return;
    }
    for (const f of r.findings) {
      const item = el('li');
      const node = el(f.hits.length ? 'button' : 'div', f.hits.length ? '' : 'still');
      const row = el('span', 'row');
      row.append(el('span', '', f.name), el('span', '', f.hits.length ? f.hits.length + ' 处' : '全文'));
      node.append(row, el('span', 'tip', f.tip));
      if (f.hits.length) {
        node.type = 'button';
        node.dataset.id = f.id;
        node.setAttribute('aria-pressed', 'false');
      }
      item.append(node);
      list.append(item);
    }
  }

  function focusRule(id, scrollDoc) {
    const same = focused && focused.id === id;
    const marks = [...document.querySelectorAll('mark')];
    const mine = id ? marks.filter((n) => n.dataset.ids.split(' ').includes(id)) : [];
    const next = same && scrollDoc ? focused.at + 1 : 0;
    const off = !id || (same && (!scrollDoc || next >= mine.length));
    focused = off ? null : { id, at: next };
    $('doc').classList.toggle('focus', !off);
    marks.forEach((n) => n.classList.toggle('hit', !off && mine.includes(n)));
    document.querySelectorAll('#finds button').forEach((b) => b.setAttribute('aria-pressed', String(!off && b.dataset.id === id)));
    if (!off && scrollDoc) mine[next].scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'center' });
  }

  $('finds').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) focusRule(b.dataset.id, true);
  });
  $('doc').addEventListener('click', (e) => {
    const mark = e.target.closest('mark');
    if (!mark) return focusRule(null);
    focusRule(mark.dataset.ids.split(' ')[0], false);
    const b = document.querySelector('#finds button[aria-pressed="true"]');
    if (b && innerWidth > 860) b.scrollIntoView({ block: 'nearest' });
  });

  function toEditor() {
    $('check').scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'start' });
    box.focus({ preventScroll: true });
  }
  function reset() {
    fill('');
    toEditor();
  }
  $('edit').addEventListener('click', toEditor);
  $('again').addEventListener('click', reset);

  /* ---------- 静态部分 ---------- */

  for (let i = 0; i <= 100; i += TICK) $('ticks').append(el('i'));

  const GROUPS = { 句子: '句子', 段落: '段落', 用词: '用词', 残留: '粘贴残留' };
  for (const key of Object.keys(GROUPS)) {
    const group = el('div', 'group');
    const dl = el('dl');
    for (const q of RULES.filter((x) => x.group === key)) {
      const d = el('div');
      d.append(el('dt', '', q.name), el('dd', '', q.tip));
      dl.append(d);
    }
    group.append(el('h3', '', GROUPS[key]), dl);
    $('rules').append(group);
  }

  const SAMPLE = [
    '随着人工智能技术的不断发展，教育领域正在经历一场深刻的变革。在当今社会，如何平衡技术与人文，已经成为一个不可忽视的重要议题。',
    '首先，人工智能为个性化学习提供了新的可能。它不仅能够分析学生的学习数据，还能够根据不同的需求推送合适的内容。这意味着，学习不再是千篇一律的灌输，而是因材施教的探索。其次，人工智能减轻了教师的重复劳动，使教师能够把更多精力投入到情感交流、价值引导和创新教学之中。',
    '然而，值得注意的是，技术是一把双刃剑。过度依赖算法，可能削弱学生的独立思考能力；过度强调效率，可能忽视教育的人文关怀；过度追求数据，可能遮蔽个体的真实成长。从某种意义上说，教育的本质不是知识的传递，而是灵魂的唤醒。',
    '总之，人工智能与教育的深度融合既是机遇也是挑战。只有坚持以人为本，才能让技术真正赋能教育，为学生的全面发展奠定坚实基础，共同谱写教育的新篇章。'
  ].join('\n');

  refresh();
})();
