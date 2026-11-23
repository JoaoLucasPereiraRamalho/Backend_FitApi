/** Metadados do objeto como o armazenamento os vê (o que o cliente realmente enviou). */
export interface StoredObject {
  sizeBytes: number;
  contentType: string | undefined;
}

export interface UploadTarget {
  url: string;
  /** Cabeçalhos que o cliente precisa repetir no PUT, porque entram na assinatura. */
  headers: Record<string, string>;
}

/**
 * Porta do armazenamento S3-compatível. Os bytes nunca passam pela API: o cliente envia e baixa
 * por URL assinada; a API só confere o que chegou.
 */
export interface ObjectStorage {
  /** URL de PUT presa ao tipo e ao tamanho declarados (enviar outro tamanho invalida a assinatura). */
  presignUpload(input: {
    key: string;
    contentType: string;
    sizeBytes: number;
    expiresInSeconds: number;
  }): Promise<UploadTarget>;
  presignDownload(input: {
    key: string;
    expiresInSeconds: number;
    fileName?: string;
  }): Promise<string>;
  /** Grava um objeto gerado pela própria API (ex.: arquivo de exportação de dados). */
  putObject(input: { key: string; body: Uint8Array; contentType: string }): Promise<void>;
  /** `null` quando o objeto não existe. */
  head(key: string): Promise<StoredObject | null>;
  /** Primeiros bytes do objeto, para conferir o tipo real pelo conteúdo. */
  readStart(key: string, length: number): Promise<Uint8Array>;
  /** Apagar objeto que não existe não é erro. */
  delete(key: string): Promise<void>;
}

export const OBJECT_STORAGE = Symbol('OBJECT_STORAGE');
