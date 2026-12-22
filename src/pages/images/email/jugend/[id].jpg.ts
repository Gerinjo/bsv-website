import { resolve } from 'node:path';
import sharp from 'sharp';
import { youthMailArtwork } from '../../../../data/youthMailEvents.ts';

export function getStaticPaths() {
  return youthMailArtwork.map(art => ({ params: { id: art.id }, props: { art } }));
}

export async function GET({ props }: { props: { art: typeof youthMailArtwork[number] } }) {
  const { file, crop } = props.art;
  const jpeg = await sharp(resolve(file))
    .extract(crop)
    .resize(520, 260, { fit: 'contain', background: '#164f32' })
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();
  return new Response(new Uint8Array(jpeg), { headers: { 'Content-Type': 'image/jpeg' } });
}
