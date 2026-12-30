#!/bin/sh
# Usage: sign-recorder.sh <generated.csr> <public-ip> <out.crt>
# Signs a recorder's own CSR as a server certificate. The SAN, key usage and CA:FALSE are set here,
# whatever the CSR asks for. The recorder keeps its private key.
set -eu
csr="$1"; ip="$2"; out="$3"; dir="$(dirname "$0")"
openssl req -in "$csr" -noout -verify >/dev/null
ext=$(mktemp); printf 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:%s\n' "$ip" > "$ext"
openssl x509 -req -in "$csr" -CA "$dir/cos-wep-ca.crt" -CAkey "$dir/cos-wep-ca.key" -CAcreateserial -days 825 -sha256 -extfile "$ext" -out "$out"
rm -f "$ext"; openssl verify -CAfile "$dir/cos-wep-ca.crt" "$out"
openssl x509 -in "$out" -noout -subject -ext subjectAltName,basicConstraints -enddate
