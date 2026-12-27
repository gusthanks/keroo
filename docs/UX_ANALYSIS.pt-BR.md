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

## Implementado depois da análise

Com as respostas recomendadas, que podem ser revistas:

1. Compra parcelada conta uma parcela por mês, a partir do mês da compra.
2. Crédito à vista conta na data da compra.
3. "Resta" desconta o que ainda vence no mês.
4. Receitas saíram do fluxo principal. Continuam disponíveis em Contas.

- Tela inicial nova, tela de lançar com teclado próprio, aba "Gastos" e barra Início, Gastos, +, A vencer, Mais.
- Limite mensal definido na tela inicial.
- Editar e apagar parcelas, boletos pagos, divisões, contas, cartões, cofrinhos e contatos. Boletos cadastrados também podem ser editados.
- No celular, o sapo fica pequeno no cabeçalho. O sapo que anda pela tela aparece só em telas largas.
- Saldos deixaram de aparecer em Contas.

Saíram da tela inicial: patrimônio, saldo, receitas, os conselhos do sapo e o "Editar valor" do aviso de boleto (o valor agora se edita em "A vencer").

## Limites conhecidos

- Movimentos de cofrinho antigos são reconhecidos pela anotação gravada na época. Se o cofrinho foi renomeado depois, não podem ser apagados.
- Compras com juros só podem ser apagadas e lançadas de novo.
- Contas, Cartões, A vencer, Cofrinhos e Dividir receberam um ajuste para o celular, mas a estrutura das telas é a mesma.
- Atualização, sincronização e backup entre a versão publicada e esta foram testados no computador, não em dois aparelhos reais.
- A organização geral do código ainda não começou.
- Nada foi testado num iPhone real.

## Outros pontos da revisão final

Da checagem com as Web Interface Guidelines, ainda pendentes:

- A cor da barra do navegador (`theme-color`) segue o tema do sistema, não o escolhido no app.
- Alguns textos usam `...` em vez de `…`.
- A tela atual não fica registrada no endereço, então recarregar volta ao painel.
- O destaque de toque do iOS (`-webkit-tap-highlight-color`) não está definido.
