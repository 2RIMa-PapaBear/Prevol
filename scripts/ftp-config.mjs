export function ftpSecure(valeurConfig, env = process.env) {
    if (valeurConfig === false) return false;
    if (valeurConfig === true) return true;
    if (String(env.FTP_SECURE ?? '').trim() === '0') return false;
    return true;
}
