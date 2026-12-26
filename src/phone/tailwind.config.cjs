/** Même thème que l'app PC, limité aux fichiers de la page du téléphone. */
module.exports = {
  ...require('../../tailwind.config.cjs'),
  // Chemins relatifs à ce fichier : Tailwind 4 les résout depuis son dossier.
  content: ['./**/*.{ts,tsx,html}', '../renderer/src/components/ui/*.tsx']
}
