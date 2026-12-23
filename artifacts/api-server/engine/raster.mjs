// Only trusted, local drawing primitives are passed to resvg (no user markup).
import { Resvg } from '@resvg/resvg-js';
import {readFileSync} from 'node:fs';
const pages=JSON.parse(readFileSync(0,'utf8'));
for (const [id,source] of Object.entries(pages)) {
  const png=new Resvg(source,{font:{loadSystemFonts:false}}).render().asPng();
  console.log(`${id}:${png.toString('base64')}`);
}
