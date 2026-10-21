# CTPM WhatsApp Gateway — Dockerfile في جذر الريبو لمنصات ذات إعدادات افتراضية (Suga/أي PaaS)
# نفس wa-tools/Dockerfile بس الـ context جذر الريبو
FROM node:20-slim
WORKDIR /app
ENV NODE_ENV=production
COPY wa-tools/package*.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY wa-tools/server.js ./
EXPOSE 3978
CMD ["node", "server.js"]
