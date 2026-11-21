import { detectContentType } from '../file-types.js';
import { SAMPLE_BYTES } from './in-memory-files.js';

describe('detectContentType', () => {
  it.each([
    ['jpeg', 'image/jpeg'],
    ['png', 'image/png'],
    ['mp4', 'video/mp4'],
    ['pdf', 'application/pdf'],
  ] as const)('reconhece %s pelo conteúdo', (sample, type) => {
    expect(detectContentType(SAMPLE_BYTES[sample])).toBe(type);
  });

  it('não aceita executável nem arquivo vazio, mesmo com extensão de imagem', () => {
    expect(detectContentType(SAMPLE_BYTES.exe)).toBeNull();
    expect(detectContentType(new Uint8Array())).toBeNull();
  });
});
