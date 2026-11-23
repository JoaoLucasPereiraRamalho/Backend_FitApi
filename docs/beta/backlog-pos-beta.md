# Backlog depois do beta

Triagem final antes da versão 1.0. O beta fechado não chegou a ter as instalações previstas, então a lista junta os problemas achados nos testes de ponta a ponta, na revisão de segurança, na auditoria de acessibilidade e na revisão do código. O que foi corrigido durante a Sprint 9 está nos commits do FT-60 e não se repete aqui.

Impacto: **crítico** impede o uso ou expõe dados; **alto** quebra um fluxo principal; **médio** atrapalha, mas tem contorno; **baixo** é acabamento.

## 1. Corrigido nesta versão

| # | Item | Repositório | Impacto | Motivo |
| --- | --- | --- | --- | --- |
| 1 | O Início sempre sugere a primeira sessão da ficha, ignorando a rotação que o servidor calcula em `GET /me/workouts/today` | mobile | alto | O aluno abre o treino errado sem perceber |
| 2 | Nenhum e-mail sai de verdade (o `Mailer` só registra no log): verificação de e-mail, redefinição de senha, convite, exportação e exclusão | api | alto | Sem e-mail não há cadastro verificado nem senha recuperada fora do ambiente local |
| 3 | `DELETE /me` responde `500` quando o envio do aviso falha, mesmo com a exclusão já agendada | api | médio | Aparece assim que o provedor real de e-mail entra; o cliente mostra erro e o usuário repete |
| 4 | Depois de recarregar o painel, o nome do treinador some do menu e da saudação | api, web | médio | O refresh traz só o token, e `GET /me` e `PATCH /me`, previstos no `API.md`, não tinham sido implementados |
| 5 | A homologação não tem worker: outbox, push, exportação, exclusão e retenção não rodam lá | api | médio | Os fluxos assíncronos só seriam testados em produção |

Nenhum item crítico ficou aberto.

## 2. Limitações conhecidas da 1.0

| Item | Impacto | Contorno |
| --- | --- | --- |
| O app não guarda a resposta de `GET /me/workouts/today`: sem rede, o Início volta a sugerir a primeira sessão da ficha salva | médio | O aluno escolhe a sessão em Treinos, que funciona offline |
| O bucket de arquivos não tem backup próprio | médio | A perda de um objeto afeta só aquele arquivo; o banco tem backup diário |
| Eventos do outbox e chaves de idempotência (`synced_mutations`) não são apagados | baixo | Volume pequeno no beta; revisar a retenção com dados de uso |
| Desempenho no aparelho (abertura a frio, toque até o quadro, rolagem) não foi medido | médio | As gravações locais foram medidas no Node; o método do spike está em `fittrack-mobile/docs/a11y/review-01.md` |
| Leitor de tela (TalkBack e VoiceOver) não foi passado de ponta a ponta | médio | Papéis, rótulos, estados e anúncios estão cobertos por teste |
| Os testes de carga (k6) têm scripts e plano, mas não foram executados contra um ambiente | médio | Plano em `docs/perf/sprint-06.md` |
| Os textos de termos e política de privacidade não passaram por revisão jurídica | alto para publicar em loja | Beta fechado com usuários convidados |

## 3. Trabalhos futuros

- Entrar com Google ou Apple (RF-M01, FT-71): cortado na Sprint 9 para não reduzir segurança e LGPD.
- Avaliações físicas completas (protocolos de dobras, testes de força e de mobilidade) além das medidas corporais.
- Testes de ponta a ponta do app em emulador (Maestro) no CI.
- Publicação nas lojas (ficha, capturas de tela, política de privacidade pública) depois da revisão jurídica.
- Execução dos testes de carga e medições no aparelho, comparando com as metas da ERS.
- Retenção configurável do outbox e das chaves de idempotência.
- Cache local do treino do dia para a sugestão funcionar offline.
- Backup do armazenamento de arquivos.
- Rotas previstas no `docs/API.md` e não implementadas na 1.0 (marcadas como **Fora da 1.0**): edição do perfil de aluno e de treinador (`PATCH /me/student-profile`, `PATCH /me/trainer-profile`), "gerar outro" convite, cartão do treinador (`GET /me/trainer`; o vínculo já vem em `GET /me`), edição da anamnese pelo treinador e histórico de versões, progressão de cargas e auditoria prescrito × executado, confirmação de cargas na gamificação, e arquivos do treinador para o aluno (`/students/{id}/files`, `/files/{id}`, `/me/shared-files`). Os clientes não dependem delas.
