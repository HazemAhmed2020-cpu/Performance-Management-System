# CTPM WhatsApp Gateway — جاهزة لأي استضافة دائمة (Railway/Koyeb/Fly/VPS)
FROM node:20-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.js ./
EXPOSE 3978
# الجلسة داخل الحاوية: اربط Volume بمسار /app/.baileys_auth لثبات الربط
CMD ["node", "server.js"]
