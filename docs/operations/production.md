# Produção

Ambiente do beta fechado, separado da homologação: banco, segredos, domínio e serviços próprios. API e worker no Render (`render.production.yaml`), painel web no Cloudflare Pages (repositório `fittrack-web`).

## 1. Montagem (uma vez)

1. **Render:** New > Blueprint, este repositório, caminho do Blueprint `render.production.yaml`. Ele cria o PostgreSQL `fittrack-db-production` (plano pago, com backup diário), o grupo de variáveis `fittrack-production`, a API e o worker. Preencha as variáveis marcadas como `sync: false` com valores **novos**, nunca os da homologação:
   - `JWT_PRIVATE_KEY`: `pnpm keys:generate`;
   - `FIELD_ENCRYPTION_KEYS` e `FIELD_ENCRYPTION_ACTIVE_KEY`: `pnpm keys:field` (guarde uma cópia fora do Render: sem a chave, as anamneses ficam ilegíveis);
   - `WEB_APP_URL`: o domínio do painel de produção;
   - armazenamento: bucket só de produção, com chave de acesso limitada a ele;
   - `RESEND_API_KEY` e `MAIL_FROM`: no Resend, verifique o domínio do remetente (registros SPF e DKIM no DNS) e crie uma chave só de envio, exclusiva da produção;
   - `EXPO_ACCESS_TOKEN`: só se a segurança reforçada de push estiver ligada no Expo.
2. **Domínio:** em Settings > Custom Domains da API, aponte o domínio (ex.: `api.fittrack.app`) com o CNAME indicado; o Render emite o certificado HTTPS sozinho.
3. **Deploy hooks:** copie a URL do deploy hook da API e do worker (Settings > Deploy Hook) e deixe o auto-deploy desligado (o Blueprint já desliga).
4. **GitHub:** em Settings > Environments, crie o ambiente `production` com **Required reviewers** (quem aprova cada publicação) e:

   | Tipo | Nome | Valor |
   | --- | --- | --- |
   | Secret | `PRODUCTION_DATABASE_URL` | URL externa do banco de produção (conexão direta) |
   | Secret | `RENDER_API_DEPLOY_HOOK_URL` | Deploy hook da API |
   | Secret | `RENDER_WORKER_DEPLOY_HOOK_URL` | Deploy hook do worker |
   | Variable | `PRODUCTION_API_URL` | URL pública da API com `/v1` |

5. **Alertas:** em Notifications do Render, ligue o aviso de deploy com falha e de serviço fora do ar (e-mail ou Slack). Num monitor externo de disponibilidade, cadastre `GET /v1/health/ready` a cada 5 minutos, com aviso depois de 2 falhas seguidas. O que fazer quando um alerta chega: [`incidentes.md`](incidentes.md).

### Vídeos de técnica no armazenamento

Os vídeos que os alunos enviam ficam com o prefixo `videos/AAAA/MM/`. No bucket de produção (AWS S3), crie esta regra de ciclo de vida (S3 > bucket > Management > Lifecycle rules, ou `aws s3api put-bucket-lifecycle-configuration`), que move os vídeos para classes mais baratas com a idade e descarta partes de envios abandonados:

```json
{
  "Rules": [
    {
      "ID": "videos-por-idade",
      "Status": "Enabled",
      "Filter": { "Prefix": "videos/" },
      "Transitions": [
        { "Days": 30, "StorageClass": "STANDARD_IA" },
        { "Days": 180, "StorageClass": "GLACIER_IR" }
      ],
      "AbortIncompleteMultipartUpload": { "DaysAfterInitiation": 2 }
    }
  ]
}
```

Standard-Infrequent Access e Glacier Instant Retrieval continuam com leitura imediata (só o custo por leitura sobe), então a API e os apps não mudam: um vídeo antigo pode só demorar um pouco mais para começar a tocar. Não use Glacier Flexible nem Deep Archive para esse prefixo: neles o objeto precisa ser restaurado antes de tocar, e o app não tem esse fluxo. O MinIO local ignora as classes. O job `videos-upload-cleanup` já cancela os envios parados depois de `videoUploadExpiresHours`; a regra `AbortIncompleteMultipartUpload` cobre o caso de o worker ficar parado.

A tabela `athlete_videos` é particionada por mês. O job `videos-partitions` (todo dia, 02:30 UTC) cria as partições do mês atual e dos três seguintes; se ele ficar parado por mais tempo que isso, os envios caem na partição `athlete_videos_default`, e a próxima criação de partição daquele mês falha até essas linhas serem movidas. Confira nos logs do worker se o job está rodando.

## 2. Publicar uma versão

1. Gere a release (README, "Release e contrato OpenAPI"): `version` no `package.json`, `pnpm openapi:generate`, tag `vX.Y.Z`.
2. Em Actions > Deploy production > Run workflow, informe a tag.
3. Quem está em Required reviewers aprova. O workflow aplica as migrações, roda o seed (só cria o que falta), publica a tag na API e no worker e espera `GET /v1/health/ready` responder `200`.
4. Confira o painel e um login no app.

## 3. Saúde

| Rota | Para quê |
| --- | --- |
| `GET /v1/health/live` | O processo responde (não toca no banco) |
| `GET /v1/health/ready` | Pronto para tráfego: banco respondendo. É o health check do Render e do monitor externo |
| `GET /v1/health` | Mesmo que `ready`, mantido para a homologação |

## 4. Reversão

As migrações só andam para frente: mudança destrutiva sai em duas versões (primeiro o código para de usar, depois a coluna sai), então a versão anterior do código sempre roda no banco atual.

| Situação | O que fazer |
| --- | --- |
| Versão nova com defeito | Rodar **Deploy production** com a tag anterior. A migração já aplicada fica (é compatível com o código anterior); o seed não desfaz nada. Alternativa rápida, sem esperar o workflow: Render > serviço > Events > Rollback para o deploy anterior, na API e no worker |
| Migração com defeito | Não editar a migração publicada: criar a próxima que corrige e publicar. Se o dado foi danificado, restaurar o backup (abaixo) |
| Dado perdido ou corrompido | Restaurar o backup num banco novo (Render > banco > Recovery), validar com o roteiro de `docs/privacy/data-map.md`, seção 4, trocar a `DATABASE_URL` do grupo e reaplicar as exclusões de conta feitas depois do backup |
| Chave de cifra vazada | Gerar nova chave, colocá-la como ativa em `FIELD_ENCRYPTION_KEYS` mantendo a antiga para decifrar, publicar; recifrar e remover a antiga numa versão seguinte |

### Teste de reversão (registrar aqui)

Na homologação: publicar uma versão, publicar a seguinte e voltar para a anterior pelo workflow; conferir `/v1/health/ready`, login e a lista de alunos.

| Data | De → para | Tempo | Resultado |
| --- | --- | --- | --- |
| _pendente_ | | | |
