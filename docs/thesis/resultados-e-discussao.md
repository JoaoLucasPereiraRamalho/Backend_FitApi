# Resultados e discussão: base e roteiro

Material para os capítulos de resultados e discussão: os números já medidos, de onde vêm e os pontos que cada seção precisa cobrir. O texto corrido fica para a redação. Fontes detalhadas no [índice de evidências](evidencias.md).

## 1. Requisitos não funcionais × resultado

| Requisito | Meta | Resultado na 1.0 | Fonte | Situação |
| --- | --- | --- | --- | --- |
| Sincronização offline sem perda nem duplicata | 0 / 0 | Spike: 1000 de 1000 séries em 50 execuções (API real). Final: 60 de 60 treinos (cliente) | `docs/spikes/sync.md`, `docs/perf/relatorio-final.md` | atendido |
| RNF06 · determinismo da gamificação | Mesmo estado em qualquer ordem | 100 de 100 históricos | `determinism.spec.ts` | atendido |
| RNF07 · resumo e gamificação na finalização | Na mesma requisição, p95 < 5 s | Na mesma requisição (gancho com savepoint); p95 não medido | `docs/API.md`, seção 6 | parcial |
| RNF04 · leituras do treinador | p95 < 1 s | Não medido (sem homologação com massa) | `docs/perf/sprint-06.md` | pendente |
| Registro de série | ≤ 3 toques; 500 gravações ≤ 5 s | 2 a 3 toques (teste); 34 a 57 ms por 500 gravações no Node | `set-logging.test.tsx`, relatório final | atendido (sem aparelho) |
| RNF05 · dados de saúde | Cifra, acesso registrado, LGPD | AES-256-GCM, registro de leituras, consentimento, exportação e exclusão | `docs/privacy/data-map.md` | atendido (falta revisão jurídica) |
| Segurança | Sem achado alto aberto | Revisão 01: altos corrigidos; 2 moderados aceitos (ferramentas de desenvolvimento) | `docs/security/review-01.md` | atendido |
| Acessibilidade | WCAG 2.1 AA | 7 telas do painel sem violação no axe, nos dois temas; contraste dos tokens do app testado | `accessibility.e2e.ts`, `contrast.test.ts` | atendido (falta leitor de tela) |
| Painel: carregamento | LCP ≤ 2,5 s | 0,29 s local; 1,64 s em 4G lento, CPU ×4 | Sprint 9 (FT-56) | atendido |

## 2. Roteiro do capítulo de resultados

1. **O que foi entregue**
   - Três clientes de um mesmo contrato: 114 operações, cliente tipado gerado nos dois fronts.
   - Fluxo completo da demonstração (`docs/demo/roteiro.md`): prescrição, ativação, execução offline, sincronização, conquistas, evolução.
   - Escopo cortado e por quê (seção 4).
2. **Confiabilidade da sincronização**
   - Método do spike (proxy TCP, 50 execuções por opção, semente fixa) e o resultado das duas opções.
   - Por que a fila própria venceu o PowerSync: mesma confiabilidade, menos dependências, sem serviço extra.
   - Repetição na versão final e a diferença de método (cliente com servidor simulado).
3. **Regras no servidor e determinismo**
   - O cliente registra fatos; consequências só no servidor. Efeito: celebrações só depois da confirmação.
   - Recálculo completo dá o mesmo estado com chegada fora de ordem e reenvios (100 históricos).
4. **Segurança e privacidade**
   - Matriz rota × perfil gerada do contrato: nenhuma rota responde 5xx nem vaza recurso de outro usuário.
   - Mapa de dados, bases legais, retenção automática, exportação e exclusão com prazo.
5. **Acessibilidade e uso na academia**
   - Achados do axe e o que mudou (contraste, estrutura de lista, links), com a divergência dos tokens do Figma.
   - Alvos de 44 pt, fonte do sistema, anúncio no VoiceOver.
6. **Qualidade do código**
   - Números de testes por repositório (índice, seção 3) e o que cada camada testa.
   - Contrato verificado no CI; migrações conferidas contra o schema.
7. **Operação**
   - Homologação e produção separadas, publicação com aprovação, plano de reversão, simulação de incidente.

## 3. Roteiro da discussão

- **Monólito modular foi suficiente?** Matriz de dependências e portas mantiveram os módulos separáveis; custo: composição explícita (`app-ports.module.ts`) e uma porta por necessidade.
- **Offline primeiro tem custo.** Fila, idempotência, `DEFERRED` e ordem de chegada; ganho: o aluno treina sem rede e nada se perde.
- **Medições que faltaram.** Carga da API e desempenho no aparelho ficaram pendentes por falta de ambiente; o que isso limita nas conclusões.
- **Beta sem usuários reais.** Os defeitos vieram de testes de ponta a ponta, auditorias e revisão; o que um beta real mediria a mais (uso, retenção, satisfação).
- **Verificação de arquitetura.** A checagem automática das regras de dependência (FT-7) ficou fora da linha principal até a Sprint 10; o que isso diz sobre regras que não são verificadas no CI.
- **Divergências do planejado.** Tokens de cor diferentes do Figma por contraste; `GET /me` só na Sprint 10; e-mail real só na Sprint 10.

## 4. Limitações

- Carga da API não medida (RNF04 e o p95 do RNF07).
- Desempenho no aparelho e leitor de tela não verificados em dispositivo real.
- Beta fechado sem as instalações previstas.
- Textos legais sem revisão jurídica.
- Sem backup do armazenamento de arquivos; sem limpeza do outbox e das chaves de idempotência.
- Sem a sessão da vez em cache: offline, o Início sugere a primeira sessão da ficha.

## 5. Trabalhos futuros

Lista completa e prioridade em `docs/beta/backlog-pos-beta.md`, seção 3:

- entrar com Google ou Apple (RF-M01);
- avaliações físicas completas;
- testes de ponta a ponta do app em emulador no CI;
- publicação nas lojas;
- execução da carga e das medições no aparelho;
- `503` com `Retry-After` quando o banco estiver fora (achado da simulação de incidente).

## 6. Para revisar com o orientador

- Se os resultados "pendentes" entram como limitação ou se é preciso rodar a carga antes da entrega.
- Se o beta sem usuários reais exige outra forma de avaliação (por exemplo, sessão de uso com 2 ou 3 treinadores).
