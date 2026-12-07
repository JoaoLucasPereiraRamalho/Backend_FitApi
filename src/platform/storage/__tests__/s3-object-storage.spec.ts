import { S3ObjectStorage } from '../s3-object-storage.js';

const config = {
  endpoint: 'http://armazenamento.teste',
  region: 'us-east-1',
  bucket: 'fittrack-teste',
  accessKeyId: 'teste',
  secretAccessKey: 'teste-segredo',
  forcePathStyle: true,
};

describe('S3ObjectStorage', () => {
  const storage = new S3ObjectStorage(config);

  it('assina o envio com tipo e tamanho, no bucket por caminho', async () => {
    const target = await storage.presignUpload({
      key: 'exercise_media/u1/f1',
      contentType: 'video/mp4',
      sizeBytes: 4_200_000,
      expiresInSeconds: 900,
    });
    const url = new URL(target.url);

    expect(`${url.origin}${url.pathname}`).toBe(
      'http://armazenamento.teste/fittrack-teste/exercise_media/u1/f1',
    );
    expect(url.searchParams.get('X-Amz-Expires')).toBe('900');
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toContain('content-length');
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toContain('content-type');
    expect(target.headers).toEqual({ 'Content-Type': 'video/mp4' });
  });

  it('assina a parte de um envio multipart com o id do envio e o número da parte', async () => {
    const url = new URL(
      await storage.presignUploadPart({
        key: 'videos/2026/12/aluno/video.mp4',
        uploadId: 'envio-1',
        partNumber: 3,
        expiresInSeconds: 3600,
      }),
    );

    expect(`${url.origin}${url.pathname}`).toBe(
      'http://armazenamento.teste/fittrack-teste/videos/2026/12/aluno/video.mp4',
    );
    expect(url.searchParams.get('uploadId')).toBe('envio-1');
    expect(url.searchParams.get('partNumber')).toBe('3');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('3600');
  });

  it('assina o download com o nome do arquivo na resposta', async () => {
    const url = new URL(
      await storage.presignDownload({
        key: 'student_document/u1/f2',
        expiresInSeconds: 300,
        fileName: 'avaliação.pdf',
      }),
    );

    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
    expect(url.searchParams.get('response-content-disposition')).toBe(
      "inline; filename*=UTF-8''avalia%C3%A7%C3%A3o.pdf",
    );
  });
});
