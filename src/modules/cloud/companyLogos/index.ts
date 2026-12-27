import bytedance from './bytedance.png';
import didi from './didi.ico';
import meituan from './meituan.ico';
import kuaishou from './kuaishou.ico';
import baidu from './baidu.svg';
import qq from './qq.png';
import zhipu from './zhipu.png';
import bilibili from './bilibili.ico';

const logos = [
  { src: bytedance, names: ['字节跳动', '字节', 'bytedance'], background: '#edf8ff' },
  { src: didi, names: ['滴滴', '滴滴出行', 'didi'], background: '#fff4eb' },
  { src: meituan, names: ['美团', '美团点评', 'meituan'], background: '#fff7d7' },
  { src: kuaishou, names: ['快手', '快手科技', 'kuaishou'], background: '#fff0ec' },
  { src: baidu, names: ['百度', 'baidu'], background: '#eff1ff' },
  { src: qq, names: ['腾讯', '腾讯科技', 'tencent'], background: '#edf4ff' },
  {
    src: zhipu,
    names: ['智谱', '智谱ai', '智谱华章', 'z.ai', 'zhipu', 'zhipuai'],
    background: '#f4f4f5',
  },
  { src: bilibili, names: ['b站', '哔哩哔哩', 'bilibili'], background: '#fff0f5' },
];

const byName = new Map(logos.flatMap((logo) => logo.names.map((name) => [name, logo] as const)));

export function companyLogo(name: string) {
  return byName.get(name.normalize('NFKC').toLowerCase().replace(/\s+/g, ''));
}
