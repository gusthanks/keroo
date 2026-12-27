# Análise de UI/UX do Keroo no iPhone

Dezembro de 2026. Base: `main` em `5f4c0f1`, leitura do código e telas capturadas em 390×844 com as áreas seguras do iPhone simuladas. Nada foi testado num aparelho real.

## Objetivo do app

Um app de uso diário que não substitui o banco e não pede que você mantenha saldos. Ele responde três perguntas:

1. Quanto gastei este mês, e com o quê?
2. O que vence nos próximos dias?
3. Quanto das próximas faturas já está comprometido em parcelas?

## Problemas, por gravidade

### Corrigidos nesta etapa

| Problema | Efeito | Correção |
|---|---|---|
| Sem nenhuma conta, "Salvar Transação" não fazia nada | O primeiro gasto de quem começa do zero se perdia sem aviso | Aviso com botão "Criar conta"; salvar fica desativado |
| Sapo flutuante sobre a barra inferior | Roubava o toque das abas | No celular ele fica acima da barra, inclusive ao arrastar |
| Cabeçalho atrás do relógio | Título e botões disputavam a barra de status | `safe-area-inset-top` no cabeçalho; faixa escura no tema claro |
| Campos de valor abriam o teclado de letras | Um toque a mais em cada lançamento | `inputMode="decimal"` |
| Janelas sem respeitar as áreas seguras | Conteúdo alto podia ficar sob o relógio | Margens com `safe-area-inset`, sem arrastar a página atrás |
| Seletores e datas claros no tema escuro | Controles nativos destoavam | `color-scheme: dark` |

O idioma da página (`lang`) já é ajustado quando o app abre; só o HTML inicial declara `en`, que é o idioma padrão do projeto.

### Dependem da sua aprovação

**Os números ainda não respondem às três perguntas**

- Só a 1ª parcela de uma compra vira lançamento. Nos meses seguintes, os gastos do mês deixam as parcelas de fora.
- Compras parceladas não têm categoria, então somem do "com o quê".
- Não existe tela para definir um orçamento. A "Meta" do painel só aparece com os dados de demonstração.

**A tela inicial mostra pouco**

- O cartão do sapo ocupa cerca de metade da tela antes do primeiro número, e um segundo sapo flutua por cima.
- Patrimônio líquido e saldo em conta ocupam destaque e exigem saldos em dia.
- A tabela de últimos lançamentos corta a coluna de valor.
- "Tudo sob controle" com R$ 0,00 não diz por onde começar.

**Lançar um gasto é trabalhoso**

- A descrição é obrigatória e vem antes do valor.
- Conta e categoria são listas suspensas do sistema.

**Sinais de interface genérica**

- Emojis em avisos, botões e no humor do sapo.
- Texto técnico: "dia-âncora", "livro-caixa", "Análises determinísticas locais", "100% local-first".
- Rótulos em caixa alta espaçada, números em fonte monoespaçada e muitos cartões iguais.
- Título repetido (cabeçalho e título da página) em todas as telas.
- "Assinaturas & Boletos" é longo demais para a barra e tira o botão + do centro.

## Proposta

A prévia interativa da tela inicial e da tela de lançar gasto está em <https://claude.ai/artifact/L3MqhcLLuADwcEkthsq93P>.

- **Início:** o mês no topo, "Resta em dezembro" como número principal, valor por dia, uma barra com gasto, a vencer e limite, depois vencimentos, categorias, parcelas futuras e últimos gastos.
- **Lançar:** teclado próprio para o valor, categorias em botões, Pix, Débito, Dinheiro ou Crédito, e parcelas de 1 a 24.
- **Barra:** Início, Gastos, +, A vencer, Mais. Cofrinhos e Dividir ficam em "Mais".
- **Visual:** neutros, um só tom de destaque, sem emoji, sapo pequeno no cabeçalho.

### Dados

Não precisa de nova versão do banco (Dexie), porque os campos novos são opcionais e sem índice:

- `user_settings.monthlyLimitCents` para o limite mensal, com validação de centavos inteiros.
- `installment_plans.categoryId` para a categoria da compra parcelada.
- As contas atuais passam a aparecer como formas de pagamento. Os saldos continuam gravados, mas fora da tela, e a mudança pode ser desfeita.

O formato de backup continua o mesmo e backups antigos restauram. A sincronização deve ser testada de novo depois dessas mudanças.

## Perguntas em aberto

1. Numa compra parcelada, o mês conta só a parcela (recomendado) ou o valor total?
2. Crédito à vista conta na data da compra (recomendado) ou no mês da fatura?
3. "Resta" já desconta o que ainda vence no mês? Recomendado: sim.
4. Receitas saem do fluxo principal? Recomendado: sim.

## Outros pontos da revisão final

Da checagem com as Web Interface Guidelines, ainda pendentes:

- A cor da barra do navegador (`theme-color`) segue o tema do sistema, não o escolhido no app.
- Alguns textos usam `...` em vez de `…`.
- A tela atual não fica registrada no endereço, então recarregar volta ao painel.
- O destaque de toque do iOS (`-webkit-tap-highlight-color`) não está definido.
