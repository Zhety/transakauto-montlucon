// Découpe le tableau des garanties de l'assureur (dernière page des plaquettes) en carreaux JPEG.
// Une seule grande image se redessine mal quand on zoome dans un lecteur PDF de téléphone :
// la page est donc composée de petites images posées bord à bord (voir warrantyGridPage dans
// src/lib/plaquette/pdf.ts, qui reprend les mêmes dimensions).
//
//   node scripts/garantie-carreaux.mjs <image du tableau, à l'endroit et recadrée>
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const WIDTH = 2600
const HEIGHT = 1814
const COLS = 4
const ROWS = 3
const OVERLAP = 4 // pixels repris chez le voisin, pour qu'aucun filet n'apparaisse entre deux carreaux
const OUT = path.join(process.cwd(), 'src', 'assets', 'plaquette')

const source = process.argv[2]
if (!source) {
  console.log('usage : node scripts/garantie-carreaux.mjs <image du tableau, à l’endroit et recadrée>')
  process.exit(1)
}

const full = await sharp(source).resize({ width: WIDTH, height: HEIGHT, fit: 'fill' }).png().toBuffer()
const xs = Array.from({ length: COLS + 1 }, (_, i) => Math.round((i * WIDTH) / COLS))
const ys = Array.from({ length: ROWS + 1 }, (_, i) => Math.round((i * HEIGHT) / ROWS))
let total = 0
for (let row = 0; row < ROWS; row++) {
  for (let col = 0; col < COLS; col++) {
    const left = Math.max(0, xs[col] - OVERLAP)
    const top = Math.max(0, ys[row] - OVERLAP)
    const right = Math.min(WIDTH, xs[col + 1] + OVERLAP)
    const bottom = Math.min(HEIGHT, ys[row + 1] + OVERLAP)
    // JPEG classique (non progressif) : c'est le format que tous les lecteurs décodent le plus simplement.
    const data = await sharp(full)
      .extract({ left, top, width: right - left, height: bottom - top })
      .jpeg({ quality: 86, progressive: false, optimiseCoding: true, trellisQuantisation: true, overshootDeringing: true })
      .toBuffer()
    fs.writeFileSync(path.join(OUT, `garantie-wtw-l${row + 1}c${col + 1}.jpg`), data)
    total += data.length
  }
}
console.log(`${COLS * ROWS} carreaux écrits dans ${OUT} (${Math.round(total / 1024)} Ko)`)
