// Original, silent examples. Nothing on this page reads vehicle or streaming-service data.
export const examples = [
  {
    title: '开向黄昏',
    image: 'cover.svg',
    words: [
      '街角的风 慢慢吹',
      '晚霞落进了后视镜',
      '穿过一整片橘色的云',
      '沿着海岸 开向黄昏',
      '听见潮水在唱歌',
      '把这一路的温柔',
      '都交给晚风',
      '等天空只剩一颗星',
      '我们再靠近一点',
      '海面闪烁着回音',
      '世界慢慢地安静',
      '晚安 这座城',
    ],
  },
  {
    title: 'After the Last Train',
    image: 'night.svg',
    translations: [
      '路灯在水里折成两半',
      '渡船划开一片蓝',
      '月亮穿过松林',
      '画出一道银线',
      '我们错过了回家的末班车',
      '就让河流带路吧',
      '绕远一点，穿过树林',
      '你的外套披在我肩上',
      '我们的鞋里灌满了雨水',
      '那些珍藏的小事',
      '在小镇熟睡的时候',
      '又一件件浮上心头',
    ],
    words: [
      'Streetlights fold in two',
      'A ferry cuts the blue',
      'The moon slips through the pines',
      'And draws a silver line',
      'We missed the last train home',
      'So let the river lead',
      'The long way through the trees',
      'Your coat around my shoulders',
      'Our shoes are full of rain',
      'The little things we keep',
      'When all the town is sleeping',
      'Are coming back to me',
    ],
  },
];
export function timeline(index, source) {
  const shift = { lrclib: 0, kugou: 450, netease: -350 }[source] ?? 0;
  return examples[index].words
    .map((text, i) => {
      const t = i * 5000 + 1000 + shift;
      const stamp =
        '[00:' +
        String(Math.floor(t / 1000)).padStart(2, '0') +
        '.' +
        String(t % 1000).padStart(3, '0') +
        ']';
      const zh = examples[index].translations?.[i];
      return stamp + text + (zh ? '\n' + stamp + zh : '');
    })
    .join('\n');
}
