const signe16 = (n) => (n & 0x8000 ? -(n & 0x7fff) : n);
const signe32 = (n) => (n & 0x80000000 ? -(n & 0x7fffffff) : n);

function sections(vue) {
    const trouvees = {};
    let p = 16;
    while (p + 5 <= vue.byteLength && vue.getUint32(p) !== 0x37373737) {
        const longueur = vue.getUint32(p);
        if (longueur < 5 || p + longueur > vue.byteLength) throw new Error('GRIB tronqué');
        trouvees[vue.getUint8(p + 4)] = new DataView(vue.buffer, vue.byteOffset + p, longueur);
        p += longueur;
    }
    for (const n of [1, 3, 4, 5, 6, 7]) if (!trouvees[n]) throw new Error(`GRIB sans section ${n}`);
    return trouvees;
}

function lireBits(vue, debut, nombre, bits) {
    const valeurs = new Uint32Array(nombre);
    if (bits === 0) return valeurs;
    if (debut + Math.ceil(nombre * bits / 8) > vue.byteLength) throw new Error('GRIB : données incomplètes');
    let reserve = 0, disponibles = 0, p = debut;
    for (let i = 0; i < nombre; i++) {
        while (disponibles < bits) {
            reserve = ((reserve << 8) | vue.getUint8(p++)) >>> 0;
            disponibles += 8;
        }
        disponibles -= bits;
        valeurs[i] = reserve >>> disponibles;
        reserve &= (1 << disponibles) - 1;
    }
    return valeurs;
}

export function lireGrib(tampon) {
    const vue = new DataView(tampon);
    if (vue.byteLength < 20 || vue.getUint32(0) !== 0x47524942 || vue.getUint8(7) !== 2) throw new Error('réponse non GRIB2');
    const s = sections(vue);
    if (s[3].getUint16(12) !== 0 || s[3].getUint8(71) !== 0) throw new Error('grille GRIB non prise en charge');
    if (s[4].getUint8(17) !== 1) throw new Error('échéance GRIB non horaire');
    const bits = s[5].getUint8(19);
    if (s[5].getUint16(9) !== 0 || bits > 24) throw new Error('codage GRIB non pris en charge');
    const masque = s[6].getUint8(5);
    if (masque !== 0 && masque !== 255) throw new Error('masque GRIB non pris en charge');

    const ni = s[3].getUint32(30), nj = s[3].getUint32(34);
    const lon = signe32(s[3].getUint32(50)) / 1e6;
    const calcul = Date.UTC(s[1].getUint16(12), s[1].getUint8(14) - 1, s[1].getUint8(15), s[1].getUint8(16), s[1].getUint8(17), s[1].getUint8(18));
    const reference = s[5].getFloat32(11);
    const facteur = 2 ** signe16(s[5].getUint16(15));
    const diviseur = 10 ** signe16(s[5].getUint16(17));
    const brutes = lireBits(s[7], 5, s[5].getUint32(5), bits);

    const valeurs = new Float32Array(ni * nj).fill(NaN);
    let suivante = 0;
    for (let i = 0; i < valeurs.length; i++) {
        if (masque === 0 && !(s[6].getUint8(6 + (i >> 3)) & (0x80 >> (i & 7)))) continue;
        valeurs[i] = (reference + brutes[suivante++] * facteur) / diviseur;
    }
    if (suivante !== brutes.length) throw new Error('GRIB : nombre de points incohérent');
    return {
        categorie: s[4].getUint8(9),
        parametre: s[4].getUint8(10),
        calcul,
        echeance: calcul + s[4].getUint32(18) * 3600e3,
        ni, nj,
        nord: signe32(s[3].getUint32(46)) / 1e6,
        ouest: lon > 180 ? lon - 360 : lon,
        pasLon: s[3].getUint32(63) / 1e6,
        pasLat: s[3].getUint32(67) / 1e6,
        valeurs,
    };
}
