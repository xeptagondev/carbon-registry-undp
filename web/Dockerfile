FROM node:20-alpine as build
WORKDIR /app
COPY ./web .
RUN apk add python3 make g++ && rm -rf /var/cache/apk/*
RUN CI=false yarn install

ARG PORT
ENV PORT $PORT

ARG VITE_APP_BACKEND
ENV VITE_APP_BACKEND $VITE_APP_BACKEND

ARG VITE_APP_COUNTRY_NAME
ENV VITE_APP_COUNTRY_NAME $VITE_APP_COUNTRY_NAME

ARG VITE_APP_COUNTRY_NAME
ENV VITE_APP_COUNTRY_NAME $VITE_APP_COUNTRY_NAME

ARG VITE_APP_COUNTRY_FLAG_URL
ENV VITE_APP_COUNTRY_FLAG_URL $VITE_APP_COUNTRY_FLAG_URL

ARG VITE_APP_COUNTRY_CODE
ENV VITE_APP_COUNTRY_CODE $VITE_APP_COUNTRY_CODE

ARG VITE_APP_MAPBOXGL_ACCESS_TOKEN
ENV VITE_APP_MAPBOXGL_ACCESS_TOKEN $VITE_APP_MAPBOXGL_ACCESS_TOKEN

ARG VITE_APP_MAP_TYPE
ENV VITE_APP_MAP_TYPE $VITE_APP_MAP_TYPE

ARG VITE_APP_ENABLE_REGISTRATION
ENV VITE_APP_ENABLE_REGISTRATION $VITE_APP_ENABLE_REGISTRATION

# Hotjar site id. Unset = Hotjar off.
ARG VITE_APP_HOTJAR_ID
ENV VITE_APP_HOTJAR_ID $VITE_APP_HOTJAR_ID

# Build the app
RUN CI=false yarn build

# production environment
FROM nginx:stable-alpine
ARG PORT=3030
COPY --from=build /app/dist /usr/share/nginx/html
COPY ./web/docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh
COPY ./web/nginx.conf /etc/nginx/conf.d/default.conf
# Without Hotjar, drop its hosts from the CSP so it allows no unused third party.
ARG VITE_APP_HOTJAR_ID
RUN if [ -z "$VITE_APP_HOTJAR_ID" ]; then \
      sed -i -e 's| https://\*\.hotjar\.com||g' -e 's| wss://\*\.hotjar\.com||g' /etc/nginx/conf.d/default.conf; \
    fi

EXPOSE $PORT
CMD ["nginx", "-g", "daemon off;"]
