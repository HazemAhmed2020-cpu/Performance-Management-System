# CTPM WhatsApp Gateway — Northflank Sandbox (أو أي استضافة Docker دائمة)
# الجلسة بتتحفظ تلقائيًا في Neon (CREDS_DB_URL) — مفيش حاجة تربطها بـ Volume
FROM node:20-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.js ./
EXPOSE 3978
CMD ["node", "server.js"]
