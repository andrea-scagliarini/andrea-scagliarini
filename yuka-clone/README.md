# Scansiona – clone di Yuka

PWA senza dipendenze: scansiona il codice a barre di un prodotto alimentare e ottieni un punteggio 0–100.

- **Punteggio** (come Yuka): 60% qualità nutrizionale (Nutri-Score), 30% additivi, 10% biologico. Un additivo ad alto rischio limita il punteggio a 49.
- **Dati**: [Open Food Facts](https://world.openfoodfacts.org) (fallback Open Beauty Facts).
- **Funzioni**: scanner da fotocamera (BarcodeDetector, fallback ZXing), inserimento manuale, ricerca per nome, alternative migliori, cronologia e preferiti (localStorage), installabile/offline.

## Avvio
Serve HTTPS o localhost per la fotocamera:

    cd yuka-clone && python3 -m http.server 8080

Poi apri http://localhost:8080. Progetto didattico, non affiliato a Yuka; non è un parere medico.
