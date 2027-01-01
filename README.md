# PaperYwy

在浏览器里检测文章的 AI 率：逐句标出像 AI 写的地方，给出修改建议。

网址：https://althussers.github.io/PaperYwy/

- 纯静态网页，没有依赖，文章不离开浏览器
- `rules.js` 是检测规则，`app.js` 管界面，`style.css` 管样式
- 分数范围是 0–30%，按写法估算，只供改稿参考，不能代替学校指定的检测系统

本地预览：

```bash
python3 -m http.server 8790
```

规则参考了 [Signs of AI writing](https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing)、[anti-defensive-writing](https://github.com/Kiterlin/anti-defensive-writing)，以及论文 [How Close is ChatGPT to Human Experts?](https://arxiv.org/abs/2301.07597) 总结的语言差异。
