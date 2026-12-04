FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY . .
RUN npm run build && mkdir /runtime && mv dist node_modules package.json src db data scripts /runtime/

FROM node:24-bookworm-slim
ENV NODE_ENV=production APP_MODE=production APP_DB=/var/lib/jeju-on/jeju.sqlite PORT=3000
WORKDIR /app
RUN mkdir -p /var/lib/jeju-on && chown node:node /var/lib/jeju-on
COPY --from=build --chown=node:node /runtime/ ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=4s --start-period=15s CMD ["node","-e","fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
ENTRYPOINT ["sh","/app/scripts/container-entrypoint.sh"]
CMD ["node","--import","tsx","src/server/start.ts"]
