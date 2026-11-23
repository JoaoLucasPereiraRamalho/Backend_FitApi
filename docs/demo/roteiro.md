# Roteiro da demonstração (10 minutos)

Mostra o ciclo inteiro com os dados de demonstração (`pnpm db:seed:demo`): a treinadora ajusta e ativa a ficha no painel, o aluno treina com o celular em modo avião, sincroniza, vê as conquistas e a treinadora acompanha a evolução.

## 1. Preparação (na véspera)

- [ ] Ambiente: homologação com API **e worker** no ar, ou tudo local (`pnpm dev`, `pnpm dev:worker`, painel com `pnpm dev`, app com `pnpm start`).
- [ ] Banco limpo: `pnpm db:seed` e `pnpm db:seed:demo`. Contas: `demo-treinadora@fittrack.demo` (painel) e `demo-lucas@fittrack.demo` (app), senha de `DEMO_PASSWORD` (padrão `Demo!2026fit`).
- [ ] App de distribuição interna instalado no celular, com login do Lucas feito e a ficha já baixada.
- [ ] Notificações do app permitidas; celular com a tela sem bloqueio automático; brilho no máximo.
- [ ] Painel aberto no navegador com login da Carla; zoom em 125% para o projetor.
- [ ] Espelhamento do celular testado no projetor (ou câmera de mesa).
- [ ] Vídeo do plano B no notebook, fora da nuvem.

## 2. Roteiro

| Tempo | Onde | O que fazer | O que dizer |
| --- | --- | --- | --- |
| 0:00–1:00 | Slide | Problema: treinador prescreve em planilha e mensagem; o aluno treina sem internet na academia | Três usuários: treinador, aluno, e a regra de negócio que não pode depender do aparelho |
| 1:00–2:30 | Painel · Dashboard | Mostrar a semana da carteira; Pedro em alerta (esforço 10) e Rafael inativo | Tudo calculado no servidor; o painel só exibe |
| 2:30–4:00 | Painel · Lucas · Ficha | Editar a ficha ativa: trocar a carga de um exercício e ativar; mostrar que virou uma nova versão | Editar uma ficha ativa cria um novo mesociclo: o histórico continua apontando para o que foi treinado (RN05) |
| 4:00–4:30 | App · Início | Sair do app e voltar (ele baixa a ficha ao voltar para a frente); a ficha nova chega, com a notificação "Novo treino" (precisa do worker) | O app baixa a ficha e guarda no aparelho |
| 4:30–6:30 | App · modo avião | Ligar o modo avião. Iniciar o treino da vez, registrar duas séries (2 a 3 toques cada), pular o descanso, finalizar com esforço 8 | Sem rede tudo funciona: série e fila gravadas juntas no SQLite; o resumo é local, as conquistas esperam o servidor ("sincronize para ver suas conquistas") |
| 6:30–7:30 | App · rede de volta | Desligar o modo avião; mostrar o envio; abrir Conquistas | A fila envia com chave de idempotência: reenviar não duplica. Semana e badges vêm do servidor |
| 7:30–9:00 | Painel · Lucas · Evolução e Timeline | O treino recém-feito na timeline; gráfico de carga do exercício e a tabela alternativa | Mesmos dados, mesmo contrato OpenAPI para os dois clientes |
| 9:00–10:00 | Slide | Arquitetura (3 repositórios, monólito modular, offline primeiro), resultados e trabalhos futuros | Números de `docs/thesis/resultados-e-discussao.md` |

Se sobrar tempo: o chat (Carla manda mensagem, chega push no celular) ou a exportação de dados (LGPD).

## 3. Plano B

| Problema | O que fazer |
| --- | --- |
| Internet do local fora | Ambiente local no notebook com o celular na mesma rede (ou roteador do próprio celular); seguir o roteiro igual |
| Homologação lenta ou fora | Mesmo do anterior; deixar o ambiente local preparado antes de começar |
| Celular não espelha | Mostrar o app pelo vídeo só nos trechos 4:00–7:30 e continuar ao vivo no painel |
| Sincronização não volta | Explicar a fila (o treino está salvo no aparelho) e mostrar o trecho do vídeo; não insistir mais de 30 s |
| Tudo falhou | Vídeo completo (10 min) com narração ao vivo |

Vídeo: gravar o roteiro inteiro, de ponta a ponta, com a mesma massa de dados, tela do celular e do painel lado a lado. Guardar também capturas de cada passo.

## 4. Ensaios

| Data | Ambiente | Tempo total | Trecho que estourou | Ajuste |
| --- | --- | --- | --- | --- |
| _pendente_ | | | | |
