# 🚀 Guia de Deploy com Docker

Este guia explica como fazer deploy seguro da aplicação usando Docker com credenciais protegidas.

---

## 📋 Pré-requisitos

- Docker e Docker Compose instalados
- Arquivo de credenciais do Google Service Account (JSON)
- Token do bot Telegram
- ID do usuário autorizado

---

## 🔐 Configuração Segura de Credenciais

### Opção 1: Desenvolvimento Local (Recomendado para testes)

```bash
# 1. Crie a pasta config no projeto
mkdir config

# 2. Copie o arquivo de credenciais do Google
cp /caminho/para/seu/credentials.json config/service-account.json

# 3. Configure permissões (Linux/Mac)
chmod 600 config/service-account.json
chmod 700 config/

# 4. Configure o .env
cp .env.example .env
nano .env  # Edite com suas credenciais
```

### Opção 2: Servidor de Produção (Mais Seguro)

```bash
# 1. Crie pasta segura fora do projeto
mkdir -p ~/.secrets/bot-gastos
chmod 700 ~/.secrets/bot-gastos

# 2. Coloque as credenciais na pasta segura
cp credentials.json ~/.secrets/bot-gastos/service-account.json
chmod 600 ~/.secrets/bot-gastos/service-account.json

# 3. Ajuste o docker-compose.yml
# Edite a linha de volume para apontar para a pasta segura:
```

**docker-compose.yml** (ajuste):

```yaml
volumes:
  # Credenciais em pasta segura do sistema
  - ~/.secrets/bot-gastos/service-account.json:/app/config/service-account.json:ro
  # Logs
  - ./logs:/app/logs
```

---

## 🏗️ Estrutura de Pastas

### Desenvolvimento:

```
nestJs/
├── config/                          # Pasta de configuração
│   └── service-account.json         # Credenciais Google (NUNCA commite!)
├── .env                             # Variáveis de ambiente (NUNCA commite!)
├── docker-compose.yml
└── ...
```

### Produção:

```
/home/usuario/
├── .secrets/                        # Pasta segura do sistema
│   └── bot-gastos/
│       └── service-account.json     # Credenciais isoladas
└── nestJs/                          # Projeto
    ├── .env
    ├── docker-compose.yml
    └── ...
```

---

---

## 🩺 Monitor de saúde (VPS)

Cron interno checa auth, portfólio, Morada (`/healthz`) e Postgres (TCP),
alerta no Telegram só quando algo cai (após `HEALTH_FAILURE_THRESHOLD`
falhas seguidas) e quando recupera. O resumo da falha é feito pelo
OpenCode CLI local (`opencode run`, sem shell, com timeout), reusando o
login/modelo gratuito já configurado na VPS — sem chave de API nova.
Nenhum log cru vai para a IA (filtro de segredos) e não há Docker
socket montado.

Para o resumo funcionar, o binário `opencode` precisa estar acessível
onde o bot roda, com a autenticação dele: instale o OpenCode na imagem
do bot ou monte o binário + a config/auth do usuário da VPS
(`~/.config/opencode` e `~/.local/share/opencode`) no container, no
`HOME` do usuário `nestjs`. Se o CLI não estiver acessível, der erro ou
estourar `OPENCODE_TIMEOUT_MS`, o alerta sai sem resumo — o monitor não
depende dele. Variáveis `OPENCODE_*`: ver `.env.example`.

Na VPS, o container precisa estar na rede externa `backend` para alcançar
`auth-server`, `portfolio-app` e `postgres-central` pelo nome. No compose
da stack (`/srv/stacks/bot-financa`), adicione ao serviço:

```yaml
    networks:
      - backend
networks:
  backend:
    external: true
```

Variáveis: ver bloco "Monitor de saúde" no `.env.example`.
Desligar: `HEALTH_MONITOR_ENABLED=false`.


### Monitoramento profissional

- Checagens leves em endpoints dedicados: auth `/auth/public-key`,
  Morada `/healthz`, portfólio via `HEAD /` (sem renderizar a home),
  Postgres via TCP. Custo quase zero pras aplicações, mesmo a cada
  5 minutos; alerta só após `HEALTH_FAILURE_THRESHOLD` falhas seguidas.
- Histórico em JSONL local (`HEALTH_HISTORY_FILE`, retenção
  `HEALTH_HISTORY_RETENTION_DAYS`): monte volume em `/app/data` na
  stack pra sobreviver a restart/recreate. Sem banco novo nem Sheets.
- Comando `/saude` (ou `/status`) no Telegram: status atual +
  uptime, latência média/p95 e quedas em 24h e 7 dias.
- Resumo diário opcional: `HEALTH_DAILY_SUMMARY_CRON` (ex.
  `0 0 9 * * *`, fuso America/Sao_Paulo). Vazio = desligado.
- Dead-man switch opcional (`HEALTH_DEADMAN_URL`, estilo
  healthchecks.io): o bot pinga a URL a cada ciclo e `<url>/fail`
  com alvo down. Se a VPS inteira cair, o ping para e o serviço
  externo avisa — único jeito de detectar a queda da própria VPS.
  A URL é secreta: só no `.env` da stack.
