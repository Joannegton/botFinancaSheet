# 🚀 Guia de Deploy com Docker

## 📋 Pré-requisitos

- Docker e Docker Compose instalados
- Token do bot Telegram e ID do usuário autorizado
- Banco PostgreSQL acessível (VPS: `postgres-central`, db `bot_financas`, role `bot_financas_app`)

## 🔐 Configuração

```bash
# 1. Configure o .env (NUNCA commitar)
cp .env.example .env
nano .env  # preencha TELEGRAM_* e as credenciais do banco
```

Variáveis de banco (nomes apenas — valores no `.env`, fora do chat):

- `DATABASE_URL` (preferida) ou `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_NAME`
- `DB_SYNCHRONIZE` (`true` apenas no primeiro deploy para criar tabelas; depois `false`)
- `DB_LOGGING`

> Não versione o `.env` nem exponha segredos. Na VPS, o arquivo fica em `/srv/stacks/botfinancasheet/.env`.

## 🏗️ Subir

```bash
docker compose up -d --build
docker compose logs -f
```

## Verificação

```bash
docker compose ps
docker compose logs --tail=100
# health (dentro da rede/container):
docker compose exec app node -e "require('http').get('http://localhost:3000/health',r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{console.log(r.statusCode,d)})})"
```

## 🩺 Monitor de saúde (VPS)

Cron interno checa auth, portfólio, Morada (`/healthz`) e Postgres (TCP),
alerta no Telegram só quando algo cai (após `HEALTH_FAILURE_THRESHOLD`
falhas seguidas) e quando recupera. Resumo opcional via OpenCode CLI local
(`opencode run`, sem chave de API nova) — só funciona se o binário/config
do OpenCode estiverem acessíveis no container; senão o alerta sai sem resumo.

O container deve estar na rede externa `backend` para alcançar
`auth-server`, `portfolio-app` e `postgres-central` pelo nome. O
`docker-compose.yml` desta versão já usa a rede `backend` externa e não
publica portas no host.

Variáveis: ver bloco "Monitor de saúde" no `.env.example`. Desligar:
`HEALTH_MONITOR_ENABLED=false`.

### Persistência do histórico

- Histórico em JSONL local (`HEALTH_HISTORY_FILE`, retenção `HEALTH_HISTORY_RETENTION_DAYS`): volume `./data:/app/data`.
- Comando `/saude` (ou `/status`) no Telegram: status atual + uptime/latência/quedas 24h/7d.
- Resumo diário opcional: `HEALTH_DAILY_SUMMARY_CRON` (ex. `0 0 9 * * *`, America/Sao_Paulo). Vazio = desligado.
- Dead-man switch opcional (`HEALTH_DEADMAN_URL`, healthchecks.io): só no `.env`, nunca no repo.

## Notas de produção (VPS)

- Sem `ports:`; exposição só por Cloudflare Tunnel (este bot não precisa de rota pública — usa polling).
- Rede `backend` externa.
- Não rode `docker compose down -v`. Não sobrescreva `.env`/`data/`/`logs/`.
