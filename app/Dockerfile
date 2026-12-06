FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && \
    apk add --no-cache zip && \
    mkdir -p /app/ota-out && \
    cd /app/www/browser && \
    zip -qr /app/ota-out/bundle.zip . && \
    MAIN_JS=$(grep -o -E 'main-[A-Za-z0-9_-]+\.js' index.html | head -n 1) && \
    STYLES_CSS=$(grep -o -E 'styles-[A-Za-z0-9_-]+\.css' index.html | head -n 1) && \
    printf '{"version":"%s-%s","url":"https://web-production-5430aa28.up.railway.app/ota/bundle.zip"}\n' "$MAIN_JS" "$STYLES_CSS" > /app/ota-out/version.json

FROM nginx:alpine
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /app/www/browser /usr/share/nginx/html
COPY --from=build /app/ota-out /usr/share/nginx/html/ota
ENV PORT=80
EXPOSE 80
CMD ["sh", "-c", "envsubst '${PORT}' < /etc/nginx/templates/default.conf.template > /etc/nginx/conf.d/default.conf && exec nginx -g 'daemon off;'"]
