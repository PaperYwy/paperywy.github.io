/* PaperYwy 检测规则
 * 每条规则返回命中的位置 [start, end]，页面据此标注原文，score() 据此计分。
 */
(function (root) {
  'use strict';

  const TOP = 20;
  const SOFTNESS = 200;
  const FLOOR = 8;

  /* ---------- 切分 ---------- */

  function splitParagraphs(text) {
    const out = [];
    const re = /[^\n]+/g;
    let m;
    while ((m = re.exec(text))) {
      if (m[0].trim()) out.push({ start: m.index, end: m.index + m[0].length, text: m[0] });
    }
    return out;
  }

  function splitSentences(par) {
    const out = [];
    const re = /(?:[^。！？!?…；.]|\.(?!\s|$))+(?:[。！？!?…；.]+[”’」』"）)]*|$)/g;
    let m;
    while ((m = re.exec(par.text))) {
      const lead = m[0].length - m[0].trimStart().length;
      const body = m[0].trim();
      if (/[\p{L}\p{N}]/u.test(body)) {
        const start = par.start + m.index + lead;
        out.push({ start, end: start + body.length, text: body });
      }
    }
    return out;
  }

  function measure(text) {
    const han = (text.match(/\p{Script=Han}/gu) || []).length;
    const words = (text.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) || []).length;
    return { han, words, count: han + words, size: han + words * 1.6 };
  }

  /* ---------- 匹配工具 ---------- */

  const all = (re) => (ctx) => {
    const out = [];
    for (const m of ctx.text.matchAll(re)) out.push([m.index, m.index + m[0].length]);
    return out;
  };

  const atSentenceStart = (re) => (ctx) => {
    const out = [];
    for (const s of ctx.sentences) {
      const m = re.exec(s.text);
      if (m && m.index === 0) out.push([s.start, s.start + m[0].length]);
    }
    return out;
  };

  const variation = (nums) => {
    const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
    const sd = Math.sqrt(nums.reduce((a, b) => a + (b - mean) ** 2, 0) / nums.length);
    return mean ? sd / mean : 0;
  };

  /* ---------- 规则 ----------
   * weight 每千字出现一次的分量；cap 每千字最多按几次计
   */
  const RULES = [
    {
      id: 'contrast', group: '句子', name: '“不是……而是……”', weight: 7, cap: 6,
      tip: '先否定一个没人主张的说法，再给出答案。直接说后半句就够了。',
      find: all(/(?:并?不(?:仅仅|单单|只|再)?是|并非)[^。！？\n]{1,40}?而是|不(?:仅仅?|只|单)(?:是)?[^。！？\n]{1,40}?(?:更是?|还是?|而且|也是)|与其说[^。！？\n]{1,40}?不如说|\bnot (?:just|only|merely|simply)\b[^.!?\n]{1,90}?(?:\bbut\b|[,;—–-]\s*it['’]?s\b)|\bit['’]?s not\b[^.!?\n]{1,70}?[,;—–-]\s*it['’]?s\b/gi)
    },
    {
      id: 'closing', group: '段落', name: '段末总结句', weight: 6, cap: 6,
      tip: '删掉这句再读一遍。内容没有变少，就不用补回来。',
      find(ctx) {
        const re = /^(?:总之|综上|总的来说|总而言之|由此可见|可见|正因如此|因此|所以|唯有|只有|让我们|相信|未来|这(?:也|不仅|正是|既是|一切|些都|都)+|这(?:说明|表明|意味着|体现|启示|告诉|提醒)|in (?:conclusion|summary)|overall|ultimately|to sum up)/i;
        return ctx.paragraphs
          .filter((p) => p.sentences.length > 1)
          .map((p) => p.sentences[p.sentences.length - 1])
          .filter((s) => re.test(s.text))
          .map((s) => [s.start, s.end]);
      }
    },
    {
      id: 'opening', group: '段落', name: '背景式开头', weight: 6, cap: 5,
      tip: '大背景和要谈的事隔得太远。从具体的人、材料或问题写起。',
      find: all(/随着[^。！？，\n]{2,28}(?:发展|进步|普及|推进|到来|兴起|提升|加快|深入)|在[^。！？，\n]{2,24}的(?:大?背景下|今天|时代|浪潮(?:中|下)|语境(?:中|下)|进程中)|(?:在)?当今(?:社会|时代|世界)|\bin (?:today['’]s|an era of|the ever-evolving)[^.,\n]{2,50}/gi)
    },
    {
      id: 'signpost', group: '段落', name: '预告与提示语', weight: 5, cap: 6,
      tip: '这句话在通知读者接下来要说什么。把要说的事直接写出来。',
      find: all(/(?:更)?(?:值得|需要|应当|必须)(?:我们)?(?:特别)?(?:注意|指出|强调|一提|关注|思考|说明)的是|不难(?:发现|看出|理解)|(?:众所周知|毋庸置疑|不可否认|显而易见|不言而喻)|本(?:文|研究)(?:旨在|将从|将对|试图|拟)|(?:接下来|下面)(?:我们)?(?:将|来)|更(?:为)?重要的是|换(?:句话说|言之)|\b(?:it is (?:important|worth|crucial) (?:to note|noting)|let['’]s (?:dive|explore)|at its core)\b/gi)
    },
    {
      id: 'defensive', group: '段落', name: '防御性表达', weight: 5, cap: 6,
      tip: '限定放得太宽，读者看不出你在哪里没有把握。写清具体条件，或者直接下判断。',
      find: all(/(?:在)?(?:一定|某种)(?:程度|意义)上(?:来说|来讲|说)?|这(?:并)?不意味着|不能(?:简单|单纯|一概)地?|并不(?:试图|否认)|(?:仅|只)(?:为|是)(?:一种|初步)(?:的)?(?:尝试|探索|探讨)|仍(?:有待|需)(?:进一步)?(?:研究|探讨|探索|完善)|\b(?:to some extent|it could be argued|in some ways)\b/gi)
    },
    {
      id: 'stock', group: '用词', name: '高频套词', weight: 3, cap: 14,
      tip: '这些词放进哪篇文章都成立。换成这篇文章里才有的事实。',
      find: all(/赋能|抓手|闭环|底层逻辑|多维度|全方位|深层次|深远(?:的)?影响|深刻(?:的|地)?(?:变革|改变|影响|揭示|体现|反映|理解)|至关重要|不可或缺|不可(?:忽视|替代)|举足轻重|日益(?:重要|凸显|增长)|相辅相成|有机(?:结合|统一|融合)|深度融合|双刃剑|新(?:的)?篇章|机遇(?:与|和)挑战|挑战(?:与|和)机遇|(?:奠定|打下)(?:了)?[^。，\n]{0,10}基础|注入(?:了)?[^。，\n]{0,10}(?:活力|动力|能量)|提供(?:了)?[^。，\n]{0,14}(?:支撑|保障|借鉴|启示|思路|可能性?|视角)|发挥(?:着|了)?[^。，\n]{0,12}作用|(?:具有|有着)[^。，\n]{0,12}(?:意义|价值)|独特(?:的)?(?:魅力|价值|视角)|(?:宏大|壮丽|复杂|生动)(?:的)?(?:图景|画卷)|交织|共同(?:构成|塑造|推动|谱写)|\b(?:delv(?:e|es|ing)|tapestry|testament|pivotal|intricate|interplay|multifaceted|groundbreaking|seamless(?:ly)?|vibrant|foster(?:s|ing)?|garner(?:s|ed)?|underscor(?:e|es|ing)|showcas(?:e|es|ing)|ever-evolving|landscape|crucial|transformative|holistic|leverag(?:e|es|ing))\b/gi)
    },
    {
      id: 'verbs', group: '用词', name: '抽象主语和万能动词', weight: 1.4, cap: 14,
      tip: '找回真正做事的人或材料，让它来当主语，再用一个具体的动词。',
      find: all(/(?:进行|加以|予以|给予|得以)(?:了|着)?(?=\p{Script=Han}{2})|(?:彰显|凸显|折射|诠释|承载|赋予|映射|构建|重塑|呈现|展现|体现)(?:出|了|着)|(?:实现|促进|推动|促使)(?:了)?[^。，、\n]{2,16}(?:发展|提升|转变|转型|融合|创新|进步|统一)|\b(?:serves?|stands?|acts?) as\b|,\s(?:highlighting|underscoring|emphasizing|reflecting|ensuring|fostering|showcasing|contributing to)\b/giu)
    },
    {
      id: 'links', group: '句子', name: '句首连接词', weight: 2.0, cap: 10,
      tip: '先看两句话本来有没有关系。意思接得上，就不用连接词。',
      find: atSentenceStart(/^(?:首先|其次|再次|再者|最后|第[一二三四五][，,、]|此外|另外|同时|与此同时|因此|然而|从而|进而|不仅如此|除此之外|一方面|另一方面|综上|总之|例如[，,]|moreover|furthermore|additionally|however|therefore|consequently|firstly|secondly|lastly|finally|in addition)/i)
    },
    {
      id: 'triple', group: '句子', name: '三项并列', weight: 1.6, cap: 10,
      tip: '凑满三项容易显得工整却空。留下真正要展开的那一两项。',
      find: all(/[^，。、！？；：“”《》（）\s\d]{2,9}、[^，。、！？；：“”《》（）\s\d]{2,9}(?:、|和|与|以及|及)[^，。、！？；：“”《》（）\s\d]{2,9}|\b[a-z]{4,}, [a-z]{4,},? and [a-z]{4,}\b/gi)
    },
    {
      id: 'parallel', group: '句子', name: '排比分句', weight: 4, cap: 6,
      tip: '几个分句字数和开头都一样。按各自的内容重新安排长短。',
      find(ctx) {
        const out = [];
        for (const s of ctx.sentences) {
          const parts = [...s.text.matchAll(/[^，,；;。！？!?]+/g)]
            .map((m) => ({ at: m.index, t: m[0].trim(), end: m.index + m[0].length }));
          let run = [];
          const flush = () => {
            if (run.length >= 3) out.push([s.start + run[0].at, s.start + run[run.length - 1].end]);
            run = [];
          };
          for (const p of parts) {
            const prev = run[run.length - 1];
            const han = /^\p{Script=Han}{4,}/u.test(p.t);
            const alike = prev && han &&
              (prev.t.slice(0, 2) === p.t.slice(0, 2) || (prev.t[0] === p.t[0] && Math.abs(prev.t.length - p.t.length) <= 2));
            if (!alike) flush();
            if (han) run.push(p);
          }
          flush();
        }
        return out;
      }
    },
    {
      id: 'dash', group: '句子', name: '破折号', weight: 2.2, cap: 8,
      tip: '破折号留给真正的插入和突转，其他地方用逗号或另起一句。',
      find: all(/——|—(?!—)(?<!——)/g)
    },
    {
      id: 'colon', group: '句子', name: '用冒号代替推理', weight: 2.6, cap: 10,
      tip: '冒号把两件事直接并在一起，中间的理由没有写出来。',
      find: all(/[^。！？；，：\s\d说道问曰云写答]{4,18}：(?!\s*(?:[“‘「『《"\n]|$))/gm)
    },
    {
      id: 'dechain', group: '句子', name: '“的”字连用', weight: 1.2, cap: 8,
      tip: '修饰太长，动作被藏起来了。拆成分句，或者改用动词。',
      find: all(/(?:[^，。！？；：、“”\n的]{1,12}的){3,}[^，。！？；：、“”\n的]{1,10}/g)
    },
    {
      id: 'vague', group: '段落', name: '指代含糊', weight: 2.4, cap: 8,
      tip: '“这一点”指的是哪件事，读者要回头找。把它写出来。',
      find: all(/这一(?:点|层|过程|现象|变化|转变|特点|特征|趋势|背景|意义|问题|维度|视角|模式|理念)|这种(?:情况|现象|变化|转变|张力|关系)/g)
    },
    {
      id: 'sameStart', group: '句子', name: '连续同一开头', weight: 4, cap: 5,
      tip: '连着几句用同一个主语起句。话题没有换，主语可以省。',
      find(ctx) {
        const out = [];
        for (const p of ctx.paragraphs) {
          let run = [];
          const flush = () => {
            if (run.length >= 3) for (const s of run.slice(1)) out.push([s.start, s.start + 2]);
            run = [];
          };
          for (const s of p.sentences) {
            if (run.length && run[0].text.slice(0, 2) !== s.text.slice(0, 2)) flush();
            if (/^\p{Script=Han}{2}/u.test(s.text)) run.push(s);
          }
          flush();
        }
        return out;
      }
    },
    {
      id: 'outline', group: '段落', name: '条目式骨架', weight: 2.6, cap: 14, free: 3,
      tip: '小标题和短条目把文章切成了提纲。把条目之间的关系写成完整的句子。',
      find: all(/^[ \t]*(?:[（(]?[一二三四五六七八九十]{1,3}[）)、.]|\d{1,2}[.、)）])[^\n。]{2,24}$|^[ \t]*\p{Script=Han}[^\n。！？；，,：:]{1,13}$/gmu)
    },
    {
      id: 'paren', group: '句子', name: '括号补充过密', weight: 1.6, cap: 14, free: 4,
      tip: '括号里的内容要紧，就写进句子；不要紧，就删掉。',
      find: all(/（[^（）\n]{2,40}）|\([^()\n]{2,40}\)/g)
    },
    {
      id: 'rhythm', group: '句子', name: '句长过于整齐', weight: 0, cap: 0,
      tip: '各句长短差不多。意思相连的合成一句，换了话题再断开。',
      find: () => [],
      whole(ctx) {
        if (ctx.sentences.length < 6) return 0;
        const v = variation(ctx.sentences.map((s) => measure(s.text).size));
        const points = Math.max(0, Math.min(1, (0.5 - v) / 0.3)) * 14;
        return points < 3 ? 0 : points;
      }
    },
    {
      id: 'chatbot', group: '残留', name: '对话残留', weight: 16, cap: 4,
      tip: '这是和 AI 对话时留下的话，直接删掉。',
      find: all(/作为(?:一个|一名|一款)?(?:AI|人工智能|大?语言模型)[^。，\n]{0,12}|希望(?:以上|这些?|本文|上述)?[^。！\n]{0,14}(?:对[你您]|[能可](?:以)?帮)[^。！\n]{0,10}|如果[你您](?:需要|愿意|还|想)[^。！\n]{0,24}(?:我可以|告诉我|随时)[^。！\n]{0,16}|^(?:当然(?:可以)?|好的)[！!，,。][^。！\n]{0,24}|^以下是[^。\n]{0,24}[：:]|\bas an AI(?: language model)?\b|\bI hope this helps\b|\blet me know if\b|^(?:certainly|of course|great question)!/gim)
    },
    {
      id: 'markup', group: '残留', name: '排版符号残留', weight: 4, cap: 6,
      tip: '粘贴时带进来的 Markdown 符号，交稿前清理掉。',
      find: all(/^#{1,6}\s[^\n]*|\*\*[^*\n]+\*\*|^\s*(?:---|\*\*\*)\s*$/gm)
    }
  ];

  /* ---------- 人写的痕迹 ----------
   * 口语虚词、语气词、第一和第二人称越多，越像随手写下的话，总分相应下调。
   * 书面文章本来就少用这些词，所以缺少它们不加分。
   */
  function looseness(text, m) {
    if (m.size < 60) return 0;
    const per = (re) => (text.match(re) || []).length / (m.size / 1000);
    const words = per(/[了就都也还又才着过把被给让去来说看想]/g);
    const spoken = per(/[吧呢啊嘛哈啦呗哦嗯呀]|其实|觉得|反正|有点|的话|什么|怎么|这么|那么/g);
    const person = per(/[我你咱](?!们)|\b(?:I|I'm|I've|my|you|don't|didn't|can't|it's|wasn't)\b/g);
    const ramp = (v, from, to) => Math.max(0, Math.min(1, (v - from) / (to - from)));
    return (ramp(words, 25, 70) + ramp(spoken, 1, 12) + ramp(person, 3, 18)) / 3;
  }

  /* ---------- 检测 ---------- */

  function analyze(input) {
    const text = input.replace(/\r\n?/g, '\n');
    const paragraphs = splitParagraphs(text);
    for (const p of paragraphs) p.sentences = splitSentences(p);
    const sentences = paragraphs.flatMap((p) => p.sentences);
    const ctx = { text, paragraphs, sentences };
    const m = measure(text);
    const thousands = Math.max(m.size, 400) / 1000;

    let total = 0;
    const findings = [];
    for (const rule of RULES) {
      const hits = rule.find(ctx);
      const density = Math.max(0, hits.length / thousands - (rule.free || 0));
      let points = Math.min(density, rule.cap) * rule.weight;
      if (rule.whole) points += rule.whole(ctx);
      if (points <= 0) continue;
      total += points;
      findings.push({ id: rule.id, name: rule.name, tip: rule.tip, hits, points });
    }
    total *= 1 - 0.75 * looseness(text, m);
    findings.sort((a, b) => b.points - a.points);

    const score = Math.round(TOP * (1 - Math.exp(-Math.max(0, total - FLOOR) / SOFTNESS)) * 10) / 10;
    const ranges = findings.flatMap((f) => f.hits);
    const flagged = sentences.filter((s) => ranges.some(([a, b]) => a < s.end && b > s.start)).length;

    return { text, score, findings, total, count: m.count, sentences: sentences.length, flagged };
  }

  const api = { analyze, measure, RULES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PaperYwy = api;
})(typeof window !== 'undefined' ? window : globalThis);
