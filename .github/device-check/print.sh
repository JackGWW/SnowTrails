# Prints a picture in the log: print.sh <name> <jpeg>
echo "SHOT-BEGIN $1"; base64 < "$2" | tr -d '\n' | fold -w 3000; echo; echo "SHOT-END $1"
