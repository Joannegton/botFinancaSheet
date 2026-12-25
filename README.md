# 📊 Bot de Registro de Gastos via Telegram

Bot do Telegram para registrar gastos pessoais. Os dados são salvos em **PostgreSQL** (TypeORM).

## 🎯 Funcionalidades

- Registrar gastos via chat no Telegram (valor, tipo, forma de pagamento, observação)
- Categorias e formas de pagamento configuráveis
- Resumo por período (dia/mês) e configuração de dia de início
- Monitor de saúde das aplicações da VPS (opcional) com alerta no Telegram

Documentação detalhada: [FUNCIONALIDADES.md](./FUNCIONALIDADES.md)

## 📋 Pré-requisitos

- Node.js 20+
- Banco PostgreSQL acessível (na VPS: `postgres-central`, db `bot_financas`)
- Bot do Telegram (token via `@BotFather`) e seu User ID

## 🚀 Rodando com Docker

```bash
# 1. Configure o ambiente
cp .env.example .env
nano .env  # preencha TELEGRAM_* e DATABASE_*

# 2. Suba
docker compose up -d --build

# 3. Logs / saúde
docker compose logs -f
curl -s http://localhost:3000/health
```

O compose desta versão **não publica porta no host** e usa a rede externa `backend` (padrão da VPS). Para rodar isolado localmente, ajuste a rede/ports conforme necessário.

## ⚙️ Configuração (.env)

Veja `.env.example` para a lista completa. Principais:

```env
# Telegram
TELEGRAM_BOT_TOKEN=...
TELEGRAM_USER_ID=...

# Banco (PostgreSQL)
DATABASE_URL=postgresql://bot_financas_app:SENHA@postgres-central:5432/bot_financas
# ou DB_HOST/DB_PORT/DB_USERNAME/DB_PASSWORD/DB_NAME
DB_SYNCHRONIZE=false   # true só no primeiro deploy para criar as tabelas

# App
NODE_ENV=production
PORT=3000
```

> Nunca versione o `.env` nem exponha segredos.

## 🗄️ Banco de dados

O schema é gerenciado pelo TypeORM. Para o **primeiro deploy** (banco vazio) você pode subir com `DB_SYNCHRONIZE=true` para criar as tabelas automaticamente e depois voltar para `false`. Em evolução de schema, prefira migrations.

Tabelas: `gastos`, `categorias`, `formas_pagamento`, `config`.

## 🛠️ Stack

- Node.js 20 / TypeScript / NestJS 10
- Telegraf (Telegram, polling)
- TypeORM + PostgreSQL (`pg`)
- Docker

## 📄 Licença

© 2026 - Projeto Privado. Todos os direitos reservados.
