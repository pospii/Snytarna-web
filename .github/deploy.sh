#!/usr/bin/env bash
# Nasazení webu na hosting přes lftp (spouští ho .github/workflows/deploy.yml).
#  1. Ověří, že cílová složka na serveru existuje a je v ní index.html (tedy živý web).
#  2. Nahraje soubory novější než na serveru (data souborů nastavuje workflow podle gitu).
#  3. Smaže na serveru soubory, které byly od posledního nasazení smazány v gitu.
#     Soubory, které v gitu nikdy nebyly (konfigurace, data z hostingu…), nechá být.
#  4. Uloží na server do .deploy-sha commit, který je teď nasazený.
#
# Proměnné z workflow:
#   FTP_URL        např. sftp://ftp.example.cz:222 nebo ftp://host (FTPS)
#   FTP_USER       přihlašovací jméno (s čárkou na konci = bez hesla, např. při přihlášení klíčem)
#   TARGET         složka webu na serveru
#   LFTP_SETTINGS  (volitelně) další příkazy set pro lftp
#   LFTP_PASSWORD  (volitelně) heslo
#
# Pozn.: příkazy lftp jsou spojené přes &&, aby se po chybě nic dalšího neprovedlo.
# (set cmd:fail-exit se nepoužívá, lftp 4.9 se s ním po chybě zasekne.)
set -euo pipefail

: "${FTP_URL:?}" "${FTP_USER:?}" "${TARGET:?}" "${GITHUB_SHA:?}" "${RUNNER_TEMP:?}"

# Co na server nepatří (a co se proto ani nemaže).
EXCLUDE_RE='^(\.git|\.github/|\.claude/|\.vscode/)|\.md$'

quote() { printf '"%s"' "${1//\"/\\\"}"; }

open_opts=""
[[ -n "${LFTP_PASSWORD:-}" ]] && open_opts="--env-password"

# Spustí příkazy lftp ve složce webu; vrátí chybu, když se nepovede připojit nebo do ní vejít.
remote() {
  lftp -c "set net:timeout 30; set net:max-retries 3; set xfer:make-backup no; ${LFTP_SETTINGS:-}
open $open_opts -u $(quote "$FTP_USER") $(quote "$FTP_URL")
cd $(quote "$TARGET") && $1"
}

# 1) Pojistka: nahrává se jen do složky, kde už web je.
if ! listing=$(remote "cls -1a"); then
  echo "::error::Nepodařilo se připojit nebo složka '$TARGET' na serveru neexistuje. Nic jsem nenahrál."
  exit 1
fi
if ! grep -qx 'index.html' <<<"$listing"; then
  echo "::error::Ve složce '$TARGET' na serveru není index.html, nejspíš to není složka webu. Nic jsem nenahrál."
  exit 1
fi
echo "Složka webu na serveru: $TARGET"

# 2) Nahrání změněných souborů.
remote "mirror --reverse --only-newer --no-perms --parallel=4 --verbose \
  --exclude '^\.git' --exclude '^\.github/' --exclude '^\.claude/' --exclude '^\.vscode/' --exclude '\.md$' \
  ./ ./"

# 3) Smazání souborů odstraněných z gitu od posledního nasazení.
prev=""
if grep -qx '.deploy-sha' <<<"$listing"; then
  prev=$(remote "cat .deploy-sha" | tr -d '[:space:]')
fi
deleted=()
if [[ -n "$prev" ]] && git cat-file -e "$prev^{commit}" 2>/dev/null; then
  echo "Poslední nasazení: $prev"
  # -z: názvy s diakritikou a mezerami přijdou beze změny
  while IFS= read -r -d '' f; do
    [[ "$f" =~ $EXCLUDE_RE ]] || deleted+=("$f")
  done < <(git diff -z --no-renames --name-only --diff-filter=D "$prev" HEAD)
else
  echo "Předchozí nasazení není známé (chybí .deploy-sha) → nic nemažu, jen ukládám výchozí stav."
fi

cmds=""
for f in "${deleted[@]}"; do
  [[ -z "$f" ]] && continue
  echo "  - $f"
  cmds+="rm -f $(quote "$f") && "
done
echo "Smazáno ze serveru: ${#deleted[@]}"

# 4) Zapamatovat nasazený commit.
printf '%s\n' "$GITHUB_SHA" > "$RUNNER_TEMP/.deploy-sha"
remote "${cmds}put $(quote "$RUNNER_TEMP/.deploy-sha") -o .deploy-sha"
