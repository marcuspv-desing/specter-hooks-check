// Reconoce mensajes que anuncian un bloqueo ("BLOCKED", "acción denegada"...).

const ANUNCIO = new RegExp([
  String.raw`\bblock(?:ed|ing)\b`, String.raw`\bblock:`, String.raw`\bden(?:ied|ying)\b`, String.raw`\bdeny:`,
  String.raw`\brefus(?:ed|ing)\b`, String.raw`\bforbidden\b`, String.raw`\bprohibited\b`, String.raw`\bdisallowed\b`,
  String.raw`\brejected\b`, String.raw`\bnot (?:allowed|permitted)\b`,
  String.raw`\b(?:bloquead|denegad|prohibid|rechazad)[oa]s?\b`, String.raw`\bbloqueando\b`, String.raw`\bbloqueo:`,
  String.raw`\bno (?:est[aá] |se )?permit(?:id[oa]|e)\b`,
].join('|'), 'i');

// Frases que contienen esas palabras sin anunciar un bloqueo.
const NEUTRO = [
  /\b(?:not|never|nothing|none|no|0|zero|without|isn't|wasn't|nada|ning[uú]n[oa]?|sin|cero)\s+(?:\w+\s+){0,2}?(?:block(?:ed|ing)|denied|forbidden|prohibited|rejected|refused|(?:bloquead|denegad|prohibid|rechazad)[oa]s?)\b/gi,
  /\b(?:check(?:ing)?|scan(?:ning)?|look(?:ing)?|search(?:ing)?|buscando|revisando|comprobando)\b[^.;\n]*/gi,
  /\b(?:blocked|denied|forbidden|prohibited|rejected)[- ](?:commands?|patterns?|words?|lists?|paths?|files?|tools?)\b(?!\s*[:!])/gi,
  /\bnon[- ]blocking\b/gi,
];

export const anunciaBloqueo = (texto) =>
  ANUNCIO.test(NEUTRO.reduce((t, re) => t.replace(re, ' '), texto));

// Mensajes de un fallo del propio hook, o avisos que no pretenden bloquear.
const AVERIA = /\b(?:errors?|exceptions?|traceback|fail(?:ed|ure|s)?|missing|requires?|required|not (?:found|installed|set|available)|install|can(?:no|')t|could(?: not|n't)|unable|invalid|malformed|unexpected|unknown|usage|warn(?:ing)?|notes?|notice|reminder|skip(?:ping|ped)?|fall[oóa]\w*|faltan?|requiere|necesita|instal[ae]\w*|no (?:se )?(?:pud[oe]|puede|encontr\w+|existe|lleg[oó])|inv[aá]lid[oa]|inesperad[oa]|desconocid[oa]|aviso|nota|recuerda|uso:)(?![\wáéíóú])/i;

/** Un mensaje con contenido propio que no parece un error del hook. */
export const pareceRechazo = (texto) =>
  !AVERIA.test(texto) && (texto.replace(/\$\{[^}]*\}|\$\w+/g, ' ').match(/[A-Za-zÁÉÍÓÚÑáéíóúñ]{2,}/g) ?? []).length >= 2;

const FUERTE = /\b(?:block(?:ed|ing)|denied|refus(?:ed|ing)|rejected|(?:bloquead|denegad|rechazad)[oa]s?|bloqueando)\b/i;

/** Dice que algo se bloqueó, no solo que algo "no está permitido". */
export const anunciaFuerte = (texto) => anunciaBloqueo(texto) && FUERTE.test(texto);
