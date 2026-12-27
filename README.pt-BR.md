<div align="center">

<img src="public/icons/icon-512.png" width="120" alt="Keroo, um sapo verde abraçado a uma moeda de ouro">

# Keroo

**Finanças pessoais privadas e local-first, com um sapinho da sorte te fazendo companhia.**

[![CI](https://github.com/gusthanks/keroo/actions/workflows/ci.yml/badge.svg)](https://github.com/gusthanks/keroo/actions/workflows/ci.yml)
[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue.svg)](LICENSE)
![PWA](https://img.shields.io/badge/PWA-instal%C3%A1vel-5a0fc8)
![Local-first](https://img.shields.io/badge/dados-local--first-2ea44f)

🇺🇸 [English](README.md) · 🇧🇷 Português (Brasil)

</div>

Use agora em **[keroo-money.vercel.app](https://keroo-money.vercel.app)** ou [rode no seu computador](#começando). Ele começa vazio, e seus dados ficam no seu navegador.

## Por que o Keroo

O Keroo é um app de finanças pessoais que roda inteiro no seu navegador. Não tem conta nem cadastro: seus números ficam guardados no seu próprio aparelho e só saem de lá se você ligar a sincronização, que é opcional e criptografada.

Ele não quer substituir o seu banco. Você não precisa atualizar saldo de conta: anota o que gastou e o que vai vencer, e o Keroo responde quanto resta no mês.

Ele foi pensado para o jeito como a gente lida com dinheiro no Brasil: compra parcelada no cartão, Pix para dividir a conta com os amigos e aquela fila de contas e boletos para não esquecer. Mesmo assim, serve para qualquer pessoa: o app fala português e inglês e trabalha com real, dólar ou euro.

O Keroo, o sapo, fica de olho nas suas contas e nos seus gastos e reage a eles. O humor dele vem de regras simples e determinísticas que rodam no seu aparelho, não de um modelo de IA.

**Idioma:** o Keroo abre em português quando o navegador está em português e em inglês em qualquer outro caso. Dá para trocar no primeiro passo do onboarding ou, a qualquer momento, em **Configurações → Idioma da Interface**; a escolha fica salva.

## Funcionalidades

**O mês de relance (Início)**
- Quanto resta do limite do mês, já descontando o que você gastou e o que ainda vai vencer. Sem limite definido, quanto você gastou.
- As contas que vencem nos próximos dias, cada uma com o botão **Paguei**.
- Gastos por categoria, as parcelas já comprometidas nos próximos meses e os últimos lançamentos.
- Setas para ver o mês anterior ou o próximo.

**Lançar um gasto**
- O botão **+** abre um teclado: valor, categoria, como você pagou (Pix, débito, dinheiro ou crédito) e, no crédito, em quantas vezes. A conta da forma de pagamento é criada no primeiro uso.
- A aba **Gastos** lista o mês. Toque em um lançamento para corrigir ou apagar.

**Cartões e parcelas**
- Compras de 1x a 24x. Cada parcela conta só no mês dela, e o crédito à vista conta no dia da compra.
- Os centavos que sobram da divisão vão sempre para a primeira parcela, então a soma bate exatamente com o valor da compra. Exemplo: R$ 100,01 em 3x vira **R$ 33,35 + R$ 33,33 + R$ 33,33**.
- Juros mensais opcionais (Tabela Price) e uma linha do tempo de 6 a 24 meses com as próximas faturas.

**A vencer**
- Assinaturas e contas recorrentes, de semanais a anuais, mantendo o dia de vencimento original mesmo em meses mais curtos.
- Cinco estados (pago, em dia, vence em breve, vence hoje, atrasado) e o custo anual de todas as suas assinaturas.
- Pagar uma conta registra o gasto e passa a conta para o próximo vencimento de uma vez. Apagar esse gasto desfaz o pagamento.

**Para quando precisar (Mais)**
- **Contas:** lançamentos por conta, receitas, transferências e importação de extrato CSV ou OFX. O arquivo é lido no navegador, com prévia, e o que já existe na conta é ignorado.
- **Cofrinhos:** metas com valor-alvo, data opcional e quanto guardar por mês.
- **Divisão & Amigos:** divida despesas meio a meio, mantenha um saldo único por pessoa e quite com um toque.
- **Configurações:** idioma, moeda, tema, backup, sincronização, senha do app, dados de demonstração e recomeço do zero.

**Keroo, o sapo**
- O humor dele (próspero, tranquilo, atento ou preocupado) vem das suas contas, do limite do mês e dos gastos. Ele fica no topo da tela; em telas largas também pode passear, e dá para desligar.

**Privacidade e dados**
- **Backup e Restauração** exporta todas as tabelas para um arquivo JSON e restaura tudo de forma atômica (detalhes em [Seus dados](#seus-dados)).
- **Sincronização entre aparelhos** (opcional) guarda uma cópia criptografada que o servidor não consegue ler.
- **Senha do app** pede uma senha quando o Keroo abre e depois de 10 minutos sem uso.
- PWA instalável que funciona offline, com tema claro, escuro ou do sistema, e um [atalho na área de trabalho do Windows](#atalho-na-área-de-trabalho-windows).

## Começando

Você precisa do Node.js 22.22.2 ou mais novo na linha 22, ou do 24.15 ou mais novo. O `.nvmrc` fixa o Node 22, e o `.npmrc` liga `engine-strict=true`, então versões antigas param já na instalação.

```bash
git clone https://github.com/gusthanks/keroo.git
cd keroo
npm ci
npm run dev          # http://localhost:5173
```

Outros scripts:

```bash
npm test             # Vitest, execução única
npm run typecheck    # tsc --noEmit
npm run build        # checagem de tipos e bundle de produção em dist/
npm run preview      # serve o dist/ em http://localhost:4173
npm run test:coverage
```

## Instalar como app

O service worker só é registrado no build de produção, então o modo offline e a instalação não funcionam com `npm run dev`. Para testar localmente:

```bash
npm run build && npm run preview
```

Depois abra http://localhost:4173 e:

- **Chrome ou Edge (computador):** clique no ícone de instalar no canto direito da barra de endereço.
- **Chrome (Android):** abra o menu e escolha *Instalar app* (ou *Adicionar à tela inicial*).
- **Safari (iPhone e iPad):** toque em *Compartilhar* → *Adicionar à Tela de Início*. No iOS isso faz diferença por dois motivos: o app abre em tela cheia, sem a barra do Safari, e o Safari pode apagar os dados de sites que você não usa há 7 dias. Apps na Tela de Início têm a própria contagem de uso, então na prática os dados deles não são apagados desse jeito.

Se for hospedar o Keroo, sirva por HTTPS. Ele funciona na raiz de um domínio ou num subcaminho (veja [Hospedagem](#hospedagem)).

## Hospedagem

O build de produção usa caminhos relativos, então a mesma pasta `dist/` funciona na raiz de um domínio (`https://exemplo.com/`) e num subcaminho, como um site de projeto no GitHub Pages (`https://usuario.github.io/keroo/`). Envie o conteúdo de `dist/` e sirva por HTTPS.

Se o seu servidor precisar de um caminho base absoluto, defina `KEROO_BASE` ao gerar o build:

```bash
KEROO_BASE=/keroo/ npm run build
```

Cada endereço guarda os próprios dados. Uma cópia aberta em `https://usuario.github.io/keroo/` não enxerga os dados de uma cópia em `http://localhost:4173`, e vice-versa. Use **Backup e Restauração** para levar os dados de um para o outro.

## Atalho na área de trabalho (Windows)

Para abrir o Keroo com dois cliques, sem digitar comandos, rode isto uma vez na pasta do projeto:

```bash
npm run desktop:shortcut
```

Ele cria um ícone **Keroo** na sua área de trabalho. Quando você clica duas vezes nele, o lançador (`scripts/launch.mjs`):

1. compila o app em `dist/` na primeira vez, o que leva alguns segundos;
2. liga um servidor pequeno em segundo plano (`scripts/serve-dist.mjs`), que só este computador acessa, na porta 4173;
3. abre o Keroo numa janela própria do Microsoft Edge, sem abas e sem barra de endereço.

O servidor desliga sozinho depois de 10 minutos sem pedidos. Uma janela do Keroo aberta continua funcionando, porque o service worker guarda uma cópia do app.

O Keroo guarda os dados no Edge, no endereço `http://localhost:4173`. Abra sempre pelo ícone (ou com `npm run app`), para ele sempre achar os mesmos dados. Se algo der errado, o lançador escreve em `keroo-launcher.log`, na pasta temporária do sistema. No macOS e no Linux, `npm run app` abre o navegador padrão.

Para pegar uma versão nova depois, rode `npm run app:update`. Ele roda `git pull`, `npm ci` e `npm run build`. Na próxima vez que você abrir o Keroo, a versão nova aparece, e seus dados continuam iguais.

## Seus dados

- Tudo fica no IndexedDB do navegador, via Dexie. A escolha de idioma e de tema também fica no `localStorage`.
- Nada sai do aparelho, a não ser que você ligue a sincronização (abaixo). O Keroo não tem contas nem analytics e, por padrão, não faz nenhuma requisição de rede além de carregar os próprios arquivos.
- Isso também quer dizer que o navegador guarda a única cópia. Limpar os dados do site, remover o navegador ou trocar de aparelho apaga tudo.
- **Configurações → Backup e Restauração → Exportar backup** salva um arquivo `keroo-backup-AAAA-MM-DD.json` com as 14 tabelas.
- **Restaurar de arquivo** confere se o arquivo é mesmo um backup do Keroo, mostra quando ele foi feito e quantos registros tem, e pede confirmação. Aí substitui todos os dados atuais numa única transação do banco: ou tudo é restaurado, ou nada muda.
- O mesmo cartão mostra quanto espaço o Keroo está usando. No fim do onboarding, o Keroo também pede ao navegador para manter o armazenamento persistente (sem garantia; quem decide é o navegador).

- **Configurações → Senha do app** liga uma senha que o Keroo pede quando abre e depois de 10 minutos sem uso. Só um hash PBKDF2-SHA-256 da senha, com sal, fica guardado, no `localStorage` deste navegador. Por isso ele não entra nos backups. A senha impede que outras pessoas que usam o computador abram o Keroo, mas não criptografa o banco de dados. Se você esquecer a senha, a tela de bloqueio pode apagar todos os dados do Keroo, para você recomeçar e restaurar um backup.

- **Configurações → Sincronização entre aparelhos** (opcional, só quando o Keroo está hospedado na Vercel com um Blob store privado ligado ao projeto) mantém os mesmos dados em mais de um aparelho. O primeiro aparelho cria uma chave de 25 caracteres e envia uma cópia cifrada para o `/api/sync` da hospedagem; o outro aparelho digita a chave. O servidor só guarda um arquivo que ele não consegue ler. A sincronização troca cópias inteiras e foi feita para usar um aparelho de cada vez: se os dois mudarem antes de sincronizar, o Keroo para e pergunta qual lado fica, e o outro lado vai para uma cópia de segurança. A chave fica no `localStorage` deste navegador, então quem consegue abrir o Keroo no aparelho consegue ler a chave; guarde-a como uma senha.

Exporte um backup com frequência e guarde em um lugar de confiança.

## Alguns conceitos

**Acerto de contas (netting).** Em vez de acompanhar cada despesa dividida separadamente, tudo entre você e uma pessoa vira um número só: quem deve a quem, e quanto.

**Jin Chan.** O sapo do dinheiro do folclore chinês, normalmente com três patas e uma moeda na boca, que traria prosperidade. O Keroo é uma versão original e mais fofa dele, segurando uma moeda de ouro com um furo quadrado.

## Notas de engenharia

- **Só centavos inteiros.** Todo valor é guardado e calculado como um número inteiro de centavos. Hooks do Dexie rejeitam valores não inteiros em qualquer campo monetário, e as divisões usam arredondamento explícito ou distribuição do resto.
- **Mascote determinístico.** `evaluateKerooMood` é uma função pura e síncrona, sem IA, sem rede e sem aleatoriedade. Os testes garantem menos de 2 ms por avaliação.
- **Paridade total de tradução.** `src/i18n/en-US.json` é a fonte de autoria e `src/i18n/pt-BR.json` precisa ter exatamente as mesmas chaves. Os testes falham se faltar uma chave ou se houver texto de interface fixo no código.
- **Testes.** Vitest com jsdom e fake-indexeddb. A CI roda a checagem de tipos, os testes e o build no Node 22 e 24.

Para ir mais fundo (documentos em inglês):

- [CLAUDE.md](CLAUDE.md): guia de engenharia, invariantes e mapa de pastas
- [AGENTS.md](AGENTS.md): regras de trabalho para pessoas e agentes de código
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): arquitetura, fluxo de dados, motor do mascote, PWA e importação de extratos
- [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md): as 14 tabelas do IndexedDB e seus índices
- [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md): tokens de cor OKLCH, tipografia e layout

## Navegadores suportados

O Keroo precisa de IndexedDB e Service Worker. Na prática:

- Chrome ou Edge 111+
- Firefox 113+
- Safari 15.4+ (macOS, iOS e iPadOS)

As cores usam `oklch()` no CSS sem fallback, e os registros novos recebem o id de `crypto.randomUUID()`. São esses dois pontos que definem o mínimo acima, e o build de produção mira os mesmos navegadores (`build.target` no `vite.config.ts`).

Abra o Keroo por HTTPS, ou em `localhost` durante o desenvolvimento. Os navegadores desligam o service worker e o `crypto.randomUUID()` em páginas HTTP comuns, então abrir o servidor de desenvolvimento no celular por um endereço como `http://192.168.x.x:5173` não funciona por completo.

## Status e limitações

O Keroo está na **v0.2.0**. Vale saber:

- **Dois idiomas:** inglês (en-US, o padrão) e português do Brasil (pt-BR).
- **A sincronização copia, não mistura.** Ela foi feita para usar um aparelho de cada vez (veja [Seus dados](#seus-dados)).
- **Compras com juros não podem ser editadas**, só apagadas e lançadas de novo.
- **A divisão é meio a meio**, entre você e um contato.
- **Regras de categorização ainda não têm tela.** Só funcionam se já existirem, por exemplo vindas de um backup restaurado.
- **Sem conexão com o banco.** Os lançamentos vêm de você ou de um extrato que você importa.

## Como contribuir

Contribuições são bem-vindas. Leia antes o [CONTRIBUTING.md](CONTRIBUTING.md) e o [Código de Conduta](CODE_OF_CONDUCT.md). Para relatar uma vulnerabilidade, siga o [SECURITY.md](SECURITY.md) em vez de abrir uma issue pública.

Antes de abrir um pull request, rode `npm run typecheck`, `npm test` e `npm run build`. A CI roda as mesmas checagens.

## Inspirações

O Keroo não compartilha código com estes projetos; eles inspiraram o visual e as ideias:

- [Sure](https://github.com/we-promise/sure), o fork comunitário do Maybe Finance: o visual calmo e minimalista
- [Actual Budget](https://actualbudget.org/): dados local-first
- [Wallos](https://github.com/ellite/Wallos): o radar de assinaturas
- [Firefly III](https://www.firefly-iii.org/) e Oinc: cofrinhos e regras de categorização automática

## Licença

[MIT](LICENSE) © 2026 Gustavo Costa (gusthx)
