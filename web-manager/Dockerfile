FROM node:24-alpine AS build
WORKDIR /app
COPY web-manager/package.json web-manager/package-lock.json ./
RUN npm ci
COPY web-manager/ ./
RUN npx ng build

FROM nginx:1.29-alpine
COPY infra/nginx/spa.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/web-manager/browser /usr/share/nginx/html
EXPOSE 80
