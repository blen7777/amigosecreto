FROM node:22-alpine
WORKDIR /app
COPY . .
ENV DATA_FILE=/data/salas.json
VOLUME /data
EXPOSE 3000
CMD ["node", "server.js"]
