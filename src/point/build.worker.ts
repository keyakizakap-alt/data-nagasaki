import { buildCloud, type BuildInput } from './build';

self.onmessage = (e: MessageEvent<BuildInput>) => {
  const out = buildCloud(e.data);
  (self as unknown as Worker).postMessage(out, [out.home.buffer, out.terrain.buffer, out.chart.buffer, out.meta.buffer]);
};
