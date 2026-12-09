<?php
// Synchronisation Prévol (prod : /sync/, canal test : /test/sync/, chacun sa base). Le serveur ne garde que des blocs chiffrés dans le navigateur (AES-GCM, clé
// tirée du code secret du pilote, jamais transmise) : il ne peut ni lire ni relier les données à
// une personne. L'identifiant reçu est lui-même dérivé du code ; on n'en stocke que l'empreinte.
//
// GET    ?id=<64 hex>                 → 200 {rev, blob, maj} | 404
// POST   {id, rev, blob}              → 200 {rev} | 409 {rev, blob, maj} (version plus récente)
// DELETE ?id=<64 hex>                 → 200 {ok}

declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

const TAILLE_MAX = 65536;        // octets de bloc chiffré par pilote
const REQ_PAR_MINUTE = 30;       // par adresse IP
const OUBLI_JOURS = 400;         // bloc non consulté depuis : effacé
const BLOCS_MAX = 5000;          // pilotes au plus par base : borne l'espace disque (5000 × 64 Ko ≈ 320 Mo)
const PURGE_ABANDON_JOURS = 30;  // base pleine : blocs jamais réécrits ni relus depuis, effacés (audit du 06/12/2026)
const TAILLE_VOL = 65536;
const VOLS_PAR_REQUETE = 4;
const VOLS_PAR_PILOTE = 60;
const VOLS_TOTAL_MAX = 25000;

function repondre(int $code, array $corps): never {
    http_response_code($code);
    echo json_encode($corps, JSON_UNESCAPED_SLASHES);
    exit;
}

// Aucune erreur PHP brute ne sort (elle donnerait le chemin du serveur) : toute exception devient une réponse JSON.
ini_set('display_errors', '0');
set_exception_handler(function (Throwable $e): void {
    repondre(503, ['erreur' => 'serveur occupé']);
});

// Base hors des dossiers publiés (/test/ est recréé par deploy:test --mirror), une par canal :
// /prevol-sync/ pour le canal test (sa base d'origine), /prevol-sync-prod/ pour la prod.
$canalTest = basename(dirname(__DIR__)) === 'test';
$dossier = $canalTest ? dirname(__DIR__, 2) . '/prevol-sync' : dirname(__DIR__) . '/prevol-sync-prod';
if (!is_dir($dossier) && !@mkdir($dossier, 0700, true)) repondre(500, ['erreur' => 'stockage']);
$garde = $dossier . '/.htaccess';
if (!is_file($garde)) {
    @file_put_contents($garde, "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nOrder allow,deny\nDeny from all\n</IfModule>\n");
}

try {
    $db = new PDO('sqlite:' . $dossier . '/sync.sqlite', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $db->exec('PRAGMA busy_timeout = 3000');
    $db->exec('CREATE TABLE IF NOT EXISTS blocs (cle TEXT PRIMARY KEY, rev INTEGER NOT NULL, blob TEXT NOT NULL, maj INTEGER NOT NULL, vu INTEGER NOT NULL)');
    $db->exec('CREATE TABLE IF NOT EXISTS debit (ip TEXT NOT NULL, minute INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (ip, minute))');
    $db->exec('CREATE TABLE IF NOT EXISTS vols (pilote TEXT NOT NULL, v TEXT NOT NULL, blob TEXT NOT NULL, efface INTEGER NOT NULL, maj INTEGER NOT NULL, PRIMARY KEY (pilote, v))');
} catch (Throwable $e) {
    repondre(500, ['erreur' => 'base']);
}

// Limite de débit : l'adresse IP n'est gardée que sous forme d'empreinte, et une minute.
$minute = intdiv(time(), 60);
$ip = hash('sha256', 'prevol-sync|' . ($_SERVER['REMOTE_ADDR'] ?? ''));
$db->prepare('DELETE FROM debit WHERE minute < ?')->execute([$minute]);
$db->prepare('INSERT INTO debit (ip, minute, n) VALUES (?, ?, 1) ON CONFLICT(ip, minute) DO UPDATE SET n = n + 1')->execute([$ip, $minute]);
$n = $db->prepare('SELECT n FROM debit WHERE ip = ? AND minute = ?');
$n->execute([$ip, $minute]);
if ((int)$n->fetchColumn() > REQ_PAR_MINUTE) repondre(429, ['erreur' => 'trop de requêtes']);

if (random_int(1, 50) === 1) {
    $db->prepare('DELETE FROM blocs WHERE vu < ?')->execute([time() - OUBLI_JOURS * 86400]);
    $db->exec('DELETE FROM vols WHERE pilote NOT IN (SELECT cle FROM blocs)');
    $db->prepare('DELETE FROM vols WHERE efface > 0 AND maj < ?')->execute([time() - OUBLI_JOURS * 86400]);
}

$methode = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$entree = [];
$corpsMax = max(TAILLE_MAX, VOLS_PAR_REQUETE * (TAILLE_VOL + 64)) + 1024;
if ($methode === 'POST') {
    $brut = (string)file_get_contents('php://input', false, null, 0, $corpsMax + 1);
    if (strlen($brut) > $corpsMax) repondre(413, ['erreur' => 'bloc']);
    $entree = json_decode($brut, true);
    if (!is_array($entree)) repondre(400, ['erreur' => 'json']);
}
$id = (string)($entree['id'] ?? $_GET['id'] ?? '');
if (!preg_match('/^[0-9a-f]{64}$/', $id)) repondre(400, ['erreur' => 'identifiant']);
$cle = hash('sha256', 'prevol-sync|' . $id);

$lire = function () use ($db, $cle) {
    $q = $db->prepare('SELECT rev, blob, maj FROM blocs WHERE cle = ?');
    $q->execute([$cle]);
    return $q->fetch(PDO::FETCH_ASSOC) ?: null;
};

$idVolValide = fn($v): bool => is_string($v) && preg_match('/^[0-9a-f]{32}$/', $v) === 1;

if ($methode === 'GET' && isset($_GET['vols'])) {
    $demande = (string)$_GET['vols'];
    if ($demande === 'liste') {
        $q = $db->prepare('SELECT v, efface FROM vols WHERE pilote = ?');
        $q->execute([$cle]);
        $liste = array_map(fn($r) => ['v' => $r['v'], 'e' => (int)$r['efface']], $q->fetchAll(PDO::FETCH_ASSOC));
        repondre(200, ['vols' => $liste]);
    }
    $ids = explode(',', $demande);
    if (count($ids) > VOLS_PAR_REQUETE || count(array_filter($ids, $idVolValide)) !== count($ids)) repondre(400, ['erreur' => 'vols']);
    $q = $db->prepare('SELECT v, blob FROM vols WHERE pilote = ? AND v = ? AND efface = 0');
    $sortie = [];
    foreach ($ids as $v) {
        $q->execute([$cle, $v]);
        $r = $q->fetch(PDO::FETCH_ASSOC);
        if ($r) $sortie[] = ['v' => $r['v'], 'blob' => $r['blob']];
    }
    repondre(200, ['vols' => $sortie]);
}

if ($methode === 'POST' && isset($entree['vols'])) {
    $vols = $entree['vols'];
    if (!is_array($vols) || !array_is_list($vols) || count($vols) > VOLS_PAR_REQUETE) repondre(400, ['erreur' => 'vols']);
    foreach ($vols as $vol) {
        if (!is_array($vol) || !$idVolValide($vol['v'] ?? null)) repondre(400, ['erreur' => 'vols']);
        $blob = $vol['blob'] ?? null;
        if (!is_string($blob) || strlen($blob) > TAILLE_VOL || !preg_match('/^[A-Za-z0-9+\/=]+$/', $blob)) repondre(413, ['erreur' => 'vol']);
    }
    $db->exec('BEGIN IMMEDIATE');
    if (!$lire()) { $db->exec('ROLLBACK'); repondre(404, ['erreur' => 'absent']); }
    $nPilote = $db->prepare('SELECT COUNT(*) FROM vols WHERE pilote = ? AND efface = 0');
    $nPilote->execute([$cle]);
    $vivants = (int)$nPilote->fetchColumn();
    $total = (int)$db->query('SELECT COUNT(*) FROM vols WHERE efface = 0')->fetchColumn();
    $ajout = $db->prepare('INSERT INTO vols (pilote, v, blob, efface, maj) VALUES (?, ?, ?, 0, ?) ON CONFLICT(pilote, v) DO NOTHING');
    $refuses = [];
    foreach ($vols as $vol) {
        if ($vivants >= VOLS_PAR_PILOTE || $total >= VOLS_TOTAL_MAX) { $refuses[] = $vol['v']; continue; }
        $ajout->execute([$cle, $vol['v'], $vol['blob'], time()]);
        if ($ajout->rowCount() > 0) { $vivants++; $total++; }
    }
    $db->exec('COMMIT');
    if ($refuses && $total >= VOLS_TOTAL_MAX) error_log('prevol-sync : stockage des vols plein');
    repondre(200, ['ok' => true, 'refuses' => $refuses]);
}

if ($methode === 'DELETE' && isset($_GET['vol'])) {
    $v = (string)$_GET['vol'];
    if (!$idVolValide($v)) repondre(400, ['erreur' => 'vol']);
    if (!$lire()) repondre(404, ['erreur' => 'absent']);
    $efface = isset($_GET['purge']) ? 2 : 1;
    $db->prepare("INSERT INTO vols (pilote, v, blob, efface, maj) VALUES (?, ?, '', ?, ?) ON CONFLICT(pilote, v) DO UPDATE SET blob = '', efface = CASE WHEN vols.efface = 1 THEN 1 ELSE excluded.efface END, maj = excluded.maj")
        ->execute([$cle, $v, $efface, time()]);
    repondre(200, ['ok' => true]);
}

if ($methode === 'GET') {
    $b = $lire();
    if (!$b) repondre(404, ['erreur' => 'absent']);
    $db->prepare('UPDATE blocs SET vu = ? WHERE cle = ?')->execute([time(), $cle]);
    repondre(200, ['rev' => (int)$b['rev'], 'blob' => $b['blob'], 'maj' => (int)$b['maj']]);
}

if ($methode === 'POST') {
    $blob = $entree['blob'] ?? null;
    $rev = $entree['rev'] ?? null;
    if (!is_string($blob) || strlen($blob) > TAILLE_MAX || !preg_match('/^[A-Za-z0-9+\/=]+$/', $blob)) repondre(413, ['erreur' => 'bloc']);
    if (!is_int($rev) || $rev < 0) repondre(400, ['erreur' => 'rev']);
    // BEGIN IMMEDIATE : le verrou d'écriture est pris avant la lecture de rev. Deux envois simultanés
    // passent alors l'un après l'autre (busy_timeout), au lieu que le second échoue faute de pouvoir prendre le verrou.
    $db->exec('BEGIN IMMEDIATE');
    $b = $lire();
    $actuelle = $b ? (int)$b['rev'] : 0;
    if ($rev !== $actuelle) {
        $db->exec('ROLLBACK');
        repondre(409, $b ? ['rev' => $actuelle, 'blob' => $b['blob'], 'maj' => (int)$b['maj']] : ['rev' => 0]);
    }
    if (!$b && (int)$db->query('SELECT COUNT(*) FROM blocs')->fetchColumn() >= BLOCS_MAX) {
        // Base pleine : des identifiants créés en masse (rev 1, jamais relus) bloqueraient toute inscription
        // pendant 400 jours. Ceux-là sont effacés d'abord, et l'événement est journalisé. « Jamais relu » :
        // vu = maj (une lecture avance vu), pour ne pas effacer la sauvegarde unique d'un vrai pilote.
        $db->prepare('DELETE FROM blocs WHERE rev = 1 AND vu = maj AND vu < ?')->execute([time() - PURGE_ABANDON_JOURS * 86400]);
        error_log('prevol-sync : base pleine, blocs abandonnés purgés');
        if ((int)$db->query('SELECT COUNT(*) FROM blocs')->fetchColumn() >= BLOCS_MAX) {
            $db->exec('ROLLBACK');
            repondre(507, ['erreur' => 'stockage plein']);
        }
    }
    $t = time();
    $db->prepare('INSERT INTO blocs (cle, rev, blob, maj, vu) VALUES (?, ?, ?, ?, ?) ON CONFLICT(cle) DO UPDATE SET rev = excluded.rev, blob = excluded.blob, maj = excluded.maj, vu = excluded.vu')
        ->execute([$cle, $actuelle + 1, $blob, $t, $t]);
    $db->exec('COMMIT');
    repondre(200, ['rev' => $actuelle + 1, 'maj' => $t]);
}

if ($methode === 'DELETE') {
    $db->prepare('DELETE FROM blocs WHERE cle = ?')->execute([$cle]);
    $db->prepare('DELETE FROM vols WHERE pilote = ?')->execute([$cle]);
    repondre(200, ['ok' => true]);
}

repondre(405, ['erreur' => 'méthode']);
