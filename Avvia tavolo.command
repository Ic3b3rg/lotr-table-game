#!/bin/zsh
cd -- "${0:A:h}" || exit 1
# Finder may start a non-interactive shell without the user's nvm path.
if [[ -f .nvmrc ]]; then
  version=$(<.nvmrc)
  node_bin="${NVM_DIR:-$HOME/.nvm}/versions/node/v$version/bin"
  if [[ -x "$node_bin/node" ]]; then
    export PATH="$node_bin:$PATH"
  fi
fi
if ! command -v node >/dev/null; then
  print 'Installa Node.js 24 LTS e segui la preparazione nel README.'
  read '?Premi Invio per chiudere.'
  exit 1
fi
if [[ ! -f dist/host.mjs ]]; then
  print 'Prima prepara il tavolo: npm ci --ignore-scripts e npm run build.'
  read '?Premi Invio per chiudere.'
  exit 1
fi
node scripts/start-table.mjs
read '?Premi Invio per chiudere.'
