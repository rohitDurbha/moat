FROM node:24-alpine
WORKDIR /moat
COPY package.json LICENSE ./
COPY src src
COPY presets presets
USER node
EXPOSE 8080
ENTRYPOINT ["node", "src/cli.js"]
CMD ["--help"]
