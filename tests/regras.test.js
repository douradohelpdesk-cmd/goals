// Testes das regras do Firestore (firestore.rules) no Firestore Emulator.
// Como rodar: veja tests/README.md.
'use strict';

const fs = require('fs');
const path = require('path');
const { test, before, beforeEach, after, describe } = require('node:test');
const {
  initializeTestEnvironment, assertSucceeds, assertFails
} = require('@firebase/rules-unit-testing');
const {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, getDocs,
  writeBatch, arrayUnion, arrayRemove, deleteField, serverTimestamp, FieldPath, Timestamp
} = require('firebase/firestore');

const HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8090';
const [host, port] = HOST.split(':');
const DIA = 86400000;

let env;

// ---------- pessoas ----------
// ana: dona da meta; bia: participa e marca; caio: participa e só acompanha;
// davi: está logado e confirmou o e-mail, mas não participa; edu: logado sem e-mail confirmado.
function ctx(uid, extra) {
  return env.authenticatedContext(uid, Object.assign({ email: uid + '@exemplo.com', email_verified: true }, extra || {})).firestore();
}
const ana = () => ctx('ana');
const bia = () => ctx('bia');
const caio = () => ctx('caio');
const davi = () => ctx('davi');
const edu = () => ctx('edu', { email_verified: false });
const anonimo = () => env.unauthenticatedContext().firestore();

// ---------- dados de exemplo ----------
function valores(n) { const v = []; for (let i = 1; i <= n; i++) v.push(i * 10); return v; }

// Meta como o app 3.2 grava (projectDoc + owner, members, updatedAt).
function meta32(over) {
  return Object.assign({
    v: 3, name: 'Viagem', goal: 550, start: '2027-01-01', end: '2027-01-10', freq: 'daily',
    values: valores(10), marks: {}, createdAt: 1764000000000,
    owner: 'ana', members: ['ana'], updatedAt: serverTimestamp()
  }, over || {});
}
// Meta já existente no banco: ana é dona; bia e caio participam; caio só acompanha.
function metaSalva(over) {
  return Object.assign({
    v: 3, name: 'Viagem', goal: 550, start: '2027-01-01', end: '2027-01-10', freq: 'daily',
    values: valores(10), marks: { '1': { t: 1, by: 'ana' } },
    extras: { abc123: { v: 50, t: 2, by: 'bia', note: '' }, def456: { v: 20.5, t: 3, by: 'ana', note: 'presente' } },
    createdAt: 1, owner: 'ana', members: ['ana', 'bia', 'caio'], roles: { caio: 'view' }, quotas: { bia: 200 },
    updatedAt: Timestamp.fromMillis(1)
  }, over || {});
}
function convite(over) {
  return Object.assign({
    metaId: 'm1', owner: 'ana', metaName: 'Viagem', ownerName: 'Ana', createdAt: Date.now(), expiresAt: Date.now() + 7 * DIA
  }, over || {});
}
const COD = 'abcdefghijklmnopqrstuvwx'; // 24 caracteres, como o app gera
const COD_UNICO = 'unicounicounicounicouni1';

async function semRegras(fn) {
  await env.withSecurityRulesDisabled(async (c) => { await fn(c.firestore()); });
}
async function preparar() {
  await semRegras(async (db) => {
    await setDoc(doc(db, 'metas/m1'), metaSalva());
    await setDoc(doc(db, 'metas/so-ana'), metaSalva({ members: ['ana'], roles: {}, quotas: {} }));
    await setDoc(doc(db, 'metas/lixo'), metaSalva({ deletedAt: 5 }));
    await setDoc(doc(db, 'metas/v2'), metaSalva({ members: ['ana'], roles: {}, quotas: {}, fromV2: true, owner: 'ana' }));
    await setDoc(doc(db, 'convites/' + COD), convite());
    await setDoc(doc(db, 'convites/' + COD_UNICO), convite({ oneUse: true }));
    await setDoc(doc(db, 'convites/vencidovencidovencido1'), convite({ expiresAt: Date.now() - 1000 }));
    await setDoc(doc(db, 'convites/outrametaoutrametaout'), convite({ metaId: 'so-ana' }));
    await setDoc(doc(db, 'convites/convitelixoconvitelixo'), convite({ metaId: 'lixo' }));
    await setDoc(doc(db, 'usuarios/ana'), { name: 'Ana', updatedAt: Timestamp.fromMillis(1) });
    await setDoc(doc(db, 'desafios/2027'), { v: 1 });
  });
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-goals-regras',
    firestore: { host, port: Number(port), rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8') }
  });
});
beforeEach(async () => { await env.clearFirestore(); await preparar(); });
after(async () => { if (env) await env.cleanup(); });

// ---------------------------------------------------------------------------
describe('1. Ler meta', () => {
  test('quem participa lê a meta e consulta as próprias metas', async () => {
    await assertSucceeds(getDoc(doc(bia(), 'metas/m1')));
    await assertSucceeds(getDocs(query(collection(caio(), 'metas'), where('members', 'array-contains', 'caio'))));
  });
  test('quem não participa não lê; consulta sem filtro é negada', async () => {
    await assertFails(getDoc(doc(davi(), 'metas/m1')));
    await assertFails(getDoc(doc(anonimo(), 'metas/m1')));
    await assertFails(getDocs(collection(bia(), 'metas')));
  });
});

// ---------------------------------------------------------------------------
describe('2. Criar meta', () => {
  test('app 3.2: cria meta diária e mensal (payDay), e meta trazida da 2.0', async () => {
    await assertSucceeds(setDoc(doc(davi(), 'metas/nova1'), meta32({ owner: 'davi', members: ['davi'] })));
    await assertSucceeds(setDoc(doc(davi(), 'metas/nova2'), meta32({ owner: 'davi', members: ['davi'], freq: 'monthly', payDay: 5 })));
    // meta trazida da 2.0: só os e-mails antigos criam (QA 9)
    const antigo = env.authenticatedContext('davi', { email: 'seu-email@exemplo.com' }).firestore();
    await assertSucceeds(setDoc(doc(antigo, 'metas/nova3'), meta32({ owner: 'davi', members: ['davi'], fromV2: true, createdAt: 1, marks: { '2': { t: 5, by: 'davi' } } })));
    await assertFails(setDoc(doc(davi(), 'metas/nova4'), meta32({ owner: 'davi', members: ['davi'], fromV2: true, createdAt: 1 })));
  });
  test('4.0: cria com depósitos avulsos e arquivada (cópia restaurada)', async () => {
    await assertSucceeds(setDoc(doc(davi(), 'metas/nova4'), meta32({ owner: 'davi', members: ['davi'], extras: { a1: { v: 10, t: 1, by: 'davi', note: '' } }, archivedAt: 9 })));
  });
  test('negado: dono diferente, mais participantes, roles, quotas, deletedAt, campo estranho, formato inválido', async () => {
    await assertFails(setDoc(doc(davi(), 'metas/x1'), meta32({ owner: 'ana', members: ['davi'] })));
    await assertFails(setDoc(doc(davi(), 'metas/x2'), meta32({ owner: 'davi', members: ['davi', 'ana'] })));
    await assertFails(setDoc(doc(davi(), 'metas/x3'), meta32({ owner: 'davi', members: ['davi'], roles: {} })));
    await assertFails(setDoc(doc(davi(), 'metas/x4'), meta32({ owner: 'davi', members: ['davi'], quotas: {} })));
    await assertFails(setDoc(doc(davi(), 'metas/x5'), meta32({ owner: 'davi', members: ['davi'], deletedAt: 1 })));
    await assertFails(setDoc(doc(davi(), 'metas/x6'), meta32({ owner: 'davi', members: ['davi'], hacker: true })));
    await assertFails(setDoc(doc(davi(), 'metas/x7'), meta32({ owner: 'davi', members: ['davi'], name: 'x'.repeat(41) })));
    await assertFails(setDoc(doc(davi(), 'metas/x8'), meta32({ owner: 'davi', members: ['davi'], values: [] })));
    await assertFails(setDoc(doc(anonimo(), 'metas/x9'), meta32({ owner: 'davi', members: ['davi'] })));
  });
});

// ---------------------------------------------------------------------------
describe('3. Quem pode marcar', () => {
  test('app 3.2: marca, desmarca (de outra pessoa) e renomeia; várias marcações só no quadro 2027 (QA 9)', async () => {
    const db = bia();
    await assertSucceeds(updateDoc(doc(db, 'metas/m1'), new FieldPath('marks', '2'), { t: Date.now(), by: 'bia' }, 'updatedAt', serverTimestamp()));
    await assertSucceeds(updateDoc(doc(db, 'metas/m1'), new FieldPath('marks', '1'), deleteField(), 'updatedAt', serverTimestamp()));
    await assertSucceeds(updateDoc(doc(db, 'metas/m1'), 'name', 'Viagem 2027', 'updatedAt', serverTimestamp()));
    await assertFails(updateDoc(doc(db, 'metas/m1'), new FieldPath('marks', '3'), { t: 1, by: 'bia' }, new FieldPath('marks', '4'), { t: 2, by: 'bia' }, 'updatedAt', serverTimestamp()));
    await semRegras(async (s) => { await setDoc(doc(s, 'metas/2027'), metaSalva({ fromV2: true })); });
    await assertSucceeds(updateDoc(doc(db, 'metas/2027'), new FieldPath('marks', '3'), { t: 1, by: 'bia' }, new FieldPath('marks', '4'), { t: 2, by: 'bia' }, 'updatedAt', serverTimestamp()));
  });
  test('depósito avulso: lança o próprio e apaga o próprio', async () => {
    const db = bia();
    await assertSucceeds(updateDoc(doc(db, 'metas/m1'), new FieldPath('extras', 'z9'), { v: 12.34, t: Date.now(), by: 'bia', note: 'troco' }, 'updatedAt', serverTimestamp()));
    await assertSucceeds(updateDoc(doc(db, 'metas/m1'), new FieldPath('extras', 'abc123'), deleteField(), 'updatedAt', serverTimestamp()));
  });
  test('negado: mudar dono, participantes, valor da meta, papéis; marcar além dos quadradinhos', async () => {
    const db = bia();
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'owner', 'bia'));
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'members', arrayUnion('davi')));
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'goal', 1));
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'roles', {}));
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'name', ''));
    const muitas = {};
    for (let i = 1; i <= 11; i++) muitas[String(i)] = { t: 1, by: 'bia' };
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'marks', muitas));
  });
  test('negado: depósito avulso de outra pessoa, inválido ou dois de uma vez', async () => {
    const db = bia();
    await assertFails(updateDoc(doc(db, 'metas/m1'), new FieldPath('extras', 'def456'), deleteField()));            // lançado pela ana
    await assertFails(updateDoc(doc(db, 'metas/m1'), new FieldPath('extras', 'z1'), { v: 10, t: 1, by: 'ana', note: '' })); // em nome de outra pessoa
    await assertFails(updateDoc(doc(db, 'metas/m1'), new FieldPath('extras', 'Z-1'), { v: 10, t: 1, by: 'bia', note: '' })); // id inválido
    await assertFails(updateDoc(doc(db, 'metas/m1'), new FieldPath('extras', 'z2'), { v: 10.005, t: 1, by: 'bia', note: '' })); // mais de 2 casas
    await assertFails(updateDoc(doc(db, 'metas/m1'), new FieldPath('extras', 'z3'), { v: 0, t: 1, by: 'bia', note: '' }));   // valor zero
    await assertFails(updateDoc(doc(db, 'metas/m1'), new FieldPath('extras', 'z4'), { v: 5, t: 1, by: 'bia', note: 'x'.repeat(61) }));
    await assertFails(updateDoc(doc(db, 'metas/m1'), new FieldPath('extras', 'z5'), { v: 5, t: 1, by: 'bia', note: '', x: 1 }));
    await assertFails(updateDoc(doc(db, 'metas/m1'), new FieldPath('extras', 'abc123', 'v'), 999));               // alterar um existente
    await assertFails(updateDoc(doc(db, 'metas/m1'), new FieldPath('extras', 'z6'), { v: 1, t: 1, by: 'bia' }, new FieldPath('extras', 'z7'), { v: 1, t: 1, by: 'bia' }));
  });
  test('negado: quem só acompanha, quem não participa e meta na lixeira', async () => {
    await assertFails(updateDoc(doc(caio(), 'metas/m1'), new FieldPath('marks', '2'), { t: 1, by: 'caio' }, 'updatedAt', serverTimestamp()));
    await assertFails(updateDoc(doc(caio(), 'metas/m1'), new FieldPath('extras', 'c1'), { v: 1, t: 1, by: 'caio', note: '' }));
    await assertFails(updateDoc(doc(davi(), 'metas/m1'), new FieldPath('marks', '2'), { t: 1, by: 'davi' }));
    await assertFails(updateDoc(doc(bia(), 'metas/lixo'), new FieldPath('marks', '2'), { t: 1, by: 'bia' }, 'updatedAt', serverTimestamp()));
  });
});

// ---------------------------------------------------------------------------
describe('4. Quem criou', () => {
  test('app 3.2: remove uma pessoa', async () => {
    await assertSucceeds(updateDoc(doc(ana(), 'metas/m1'), 'members', arrayRemove('bia')));
  });
  test('ajusta a meta, papéis, cotas, arquiva, manda para a lixeira e restaura', async () => {
    const db = ana();
    await assertSucceeds(updateDoc(doc(db, 'metas/m1'), 'goal', 700, 'end', '2027-02-10', 'freq', 'monthly', 'payDay', 10,
      'values', valores(12), 'marks', { '1': { t: 1, by: 'ana' }, '5': { t: 9, by: 'bia' } }, 'updatedAt', serverTimestamp()));
    await assertSucceeds(updateDoc(doc(db, 'metas/m1'), new FieldPath('roles', 'bia'), 'view', new FieldPath('roles', 'caio'), deleteField()));
    await assertSucceeds(updateDoc(doc(db, 'metas/m1'), new FieldPath('quotas', 'caio'), 100.5, new FieldPath('quotas', 'ana'), 250));
    await assertSucceeds(updateDoc(doc(db, 'metas/m1'), new FieldPath('extras', 'abc123'), deleteField()));   // apaga avulso de outra pessoa
    await assertSucceeds(updateDoc(doc(db, 'metas/m1'), 'archivedAt', Date.now()));
    await assertSucceeds(updateDoc(doc(db, 'metas/m1'), 'deletedAt', Date.now()));
    await assertSucceeds(updateDoc(doc(db, 'metas/m1'), 'deletedAt', deleteField(), 'archivedAt', deleteField()));
  });
  test('passa a meta para quem participa (e limpa o papel dela); passa e sai na mesma gravação', async () => {
    await assertSucceeds(updateDoc(doc(ana(), 'metas/m1'), 'owner', 'caio', new FieldPath('roles', 'caio'), deleteField()));
    await semRegras((db) => setDoc(doc(db, 'metas/m1'), metaSalva()));
    await assertSucceeds(updateDoc(doc(ana(), 'metas/m1'), 'owner', 'bia', 'members', arrayRemove('ana')));
  });
  test('negado: colocar pessoas, passar para quem não participa, dono “só acompanha”, papéis e cotas de fora', async () => {
    const db = ana();
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'members', arrayUnion('davi')));
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'owner', 'davi'));
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'owner', 'caio'));                 // caio ainda está como “só acompanha”
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'members', arrayRemove('ana')));   // dono sai sem passar a meta
    await assertFails(updateDoc(doc(db, 'metas/m1'), new FieldPath('roles', 'ana'), 'view'));
    await assertFails(updateDoc(doc(db, 'metas/m1'), new FieldPath('roles', 'davi'), 'view'));
    await assertFails(updateDoc(doc(db, 'metas/m1'), new FieldPath('roles', 'bia'), 'edit'));
    await assertFails(updateDoc(doc(db, 'metas/m1'), new FieldPath('quotas', 'davi'), 10));
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'roles', 'view'));
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'deletedAt', 'ontem'));
  });
});

// ---------------------------------------------------------------------------
describe('5. Entrar por convite', () => {
  test('app 3.2: entra com convite válido e e-mail confirmado', async () => {
    await assertSucceeds(updateDoc(doc(davi(), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', COD));
  });
  test('4.0: entra com convite de uso único e apaga o convite na mesma gravação', async () => {
    const db = davi();
    const b = writeBatch(db);
    b.update(doc(db, 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', COD_UNICO);
    b.delete(doc(db, 'convites/' + COD_UNICO));
    await assertSucceeds(b.commit());
  });
  test('negado: e-mail não confirmado, convite vencido, de outra meta, inexistente, meta na lixeira', async () => {
    await assertFails(updateDoc(doc(edu(), 'metas/m1'), 'members', arrayUnion('edu'), 'lastInvite', COD));
    await assertFails(updateDoc(doc(davi(), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', 'vencidovencidovencido1'));
    await assertFails(updateDoc(doc(davi(), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', 'outrametaoutrametaout'));
    await assertFails(updateDoc(doc(davi(), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', 'naoexistenaoexistenaoe'));
    await assertFails(updateDoc(doc(davi(), 'metas/lixo'), 'members', arrayUnion('davi'), 'lastInvite', 'convitelixoconvitelixo'));
  });
  test('negado: colocar outra pessoa, mudar outro campo, uso único sem apagar, passar de 20', async () => {
    await assertFails(updateDoc(doc(davi(), 'metas/m1'), 'members', arrayUnion('davi', 'zeca'), 'lastInvite', COD));
    await assertFails(updateDoc(doc(davi(), 'metas/m1'), 'members', arrayUnion('zeca'), 'lastInvite', COD));
    await assertFails(updateDoc(doc(davi(), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', COD, 'name', 'Minha'));
    await assertFails(updateDoc(doc(davi(), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', COD_UNICO));
    const vinte = ['ana']; for (let i = 1; i < 20; i++) vinte.push('p' + i);
    await semRegras((db) => setDoc(doc(db, 'metas/m1'), metaSalva({ members: vinte, roles: {}, quotas: {} })));
    await assertFails(updateDoc(doc(davi(), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', COD));
  });
});

// ---------------------------------------------------------------------------
describe('6. Sair', () => {
  test('app 3.2: sai sozinho; 4.0: sai e limpa o próprio papel e a própria cota', async () => {
    await assertSucceeds(updateDoc(doc(bia(), 'metas/m1'), 'members', arrayRemove('bia')));
    await assertSucceeds(updateDoc(doc(caio(), 'metas/m1'), 'members', arrayRemove('caio'), new FieldPath('roles', 'caio'), deleteField(), 'updatedAt', serverTimestamp()));
  });
  test('sai de uma meta que está na lixeira', async () => {
    await assertSucceeds(updateDoc(doc(bia(), 'metas/lixo'), 'members', arrayRemove('bia')));
  });
  test('negado: tirar outra pessoa, limpar papel de outra pessoa, mudar outro campo', async () => {
    await assertFails(updateDoc(doc(bia(), 'metas/m1'), 'members', arrayRemove('caio')));
    await assertFails(updateDoc(doc(bia(), 'metas/m1'), 'members', arrayRemove('bia'), new FieldPath('roles', 'caio'), deleteField()));
    await assertFails(updateDoc(doc(caio(), 'metas/m1'), 'members', arrayRemove('caio'), new FieldPath('quotas', 'bia'), deleteField()));
    await assertFails(updateDoc(doc(bia(), 'metas/m1'), 'members', arrayRemove('bia'), 'name', 'Tchau'));
  });
});

// ---------------------------------------------------------------------------
describe('7. Excluir meta', () => {
  test('quem criou exclui', async () => {
    await assertSucceeds(deleteDoc(doc(ana(), 'metas/m1')));
  });
  test('negado: quem participa ou não participa', async () => {
    await assertFails(deleteDoc(doc(bia(), 'metas/m1')));
    await assertFails(deleteDoc(doc(davi(), 'metas/m1')));
  });
});

// ---------------------------------------------------------------------------
describe('8. Formato válido', () => {
  test('nome de 40 caracteres, 2000 quadradinhos e 500 avulsos são aceitos', async () => {
    const extras = {};
    for (let i = 0; i < 500; i++) extras['e' + i] = { v: 1, t: 1, by: 'ana', note: '' };
    await assertSucceeds(updateDoc(doc(ana(), 'metas/m1'), 'name', 'x'.repeat(40), 'values', valores(2000), 'extras', extras));
  });
  test('negado: 2001 quadradinhos, 501 avulsos, mais marcações que quadradinhos, campo estranho, frequência e dia inválidos', async () => {
    const db = ana();
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'values', valores(2001)));
    const extras = {};
    for (let i = 0; i < 501; i++) extras['e' + i] = { v: 1, t: 1, by: 'ana', note: '' };
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'extras', extras));
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'values', [10], 'marks', { '1': { t: 1, by: 'ana' }, '2': { t: 1, by: 'ana' } }));
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'hacker', true));
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'freq', 'yearly'));
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'payDay', 29));
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'marks', 'nada'));
    await assertFails(updateDoc(doc(db, 'metas/m1'), 'quotas', [1, 2]));
  });
});

// ---------------------------------------------------------------------------
describe('9. Convites', () => {
  test('ler pelo código (logado) e listar os próprios', async () => {
    await assertSucceeds(getDoc(doc(davi(), 'convites/' + COD)));
    await assertSucceeds(getDocs(query(collection(ana(), 'convites'), where('owner', '==', 'ana'))));
    await assertSucceeds(getDocs(query(collection(ana(), 'convites'), where('owner', '==', 'ana'), where('metaId', '==', 'm1'))));
  });
  test('negado: ler sem entrar; listar todos ou os de outra pessoa', async () => {
    await assertFails(getDoc(doc(anonimo(), 'convites/' + COD)));
    await assertFails(getDocs(collection(ana(), 'convites')));
    await assertFails(getDocs(query(collection(bia(), 'convites'), where('owner', '==', 'ana'))));
  });
  test('app 3.2: dono cria convite; 4.0: convite de uso único', async () => {
    const c = { metaId: 'm1', owner: 'ana', metaName: 'Viagem', ownerName: 'Ana', createdAt: Date.now(), expiresAt: Date.now() + 7 * DIA };
    await assertSucceeds(setDoc(doc(ana(), 'convites/novoconvitenovoconvite1'), c));
    await assertSucceeds(setDoc(doc(ana(), 'convites/novoconvitenovoconvite2'), Object.assign({ oneUse: true }, c)));
  });
  test('negado: quem não é dono, código curto, validade longa ou vencida, dono diferente, campo estranho, alterar', async () => {
    const c = () => ({ metaId: 'm1', owner: 'ana', metaName: 'Viagem', ownerName: 'Ana', createdAt: Date.now(), expiresAt: Date.now() + 7 * DIA });
    await assertFails(setDoc(doc(bia(), 'convites/novoconvitenovoconvite3'), Object.assign(c(), { owner: 'bia' })));
    await assertFails(setDoc(doc(ana(), 'convites/curto'), c()));
    await assertFails(setDoc(doc(ana(), 'convites/novoconvitenovoconvite4'), Object.assign(c(), { expiresAt: Date.now() + 9 * DIA })));
    await assertFails(setDoc(doc(ana(), 'convites/novoconvitenovoconvite5'), Object.assign(c(), { expiresAt: Date.now() - DIA })));
    await assertFails(setDoc(doc(ana(), 'convites/novoconvitenovoconvite6'), Object.assign(c(), { owner: 'bia' })));
    await assertFails(setDoc(doc(ana(), 'convites/novoconvitenovoconvite7'), Object.assign(c(), { x: 1 })));
    await assertFails(setDoc(doc(ana(), 'convites/novoconvitenovoconvite8'), Object.assign(c(), { oneUse: 'sim' })));
    await assertFails(updateDoc(doc(ana(), 'convites/' + COD), 'expiresAt', Date.now() + DIA));
  });
  test('apagar: quem criou; quem acabou de entrar com convite de uso único (em lote)', async () => {
    await assertSucceeds(deleteDoc(doc(ana(), 'convites/' + COD)));
    const db = davi();
    const b = writeBatch(db);
    b.update(doc(db, 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', COD_UNICO);
    b.delete(doc(db, 'convites/' + COD_UNICO));
    await assertSucceeds(b.commit());
  });
  test('negado: apagar convite de outra pessoa; apagar uso único sem entrar; apagar convite comum ao entrar', async () => {
    await assertFails(deleteDoc(doc(bia(), 'convites/' + COD)));          // bia já participa, convite comum
    await assertFails(deleteDoc(doc(bia(), 'convites/' + COD_UNICO)));    // bia já participava antes
    await assertFails(deleteDoc(doc(davi(), 'convites/' + COD_UNICO)));   // davi não entrou
    const db = davi();
    const b = writeBatch(db);
    b.update(doc(db, 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', COD);
    b.delete(doc(db, 'convites/' + COD));
    await assertFails(b.commit());
  });
});

// ---------------------------------------------------------------------------
describe('10. Perfis', () => {
  test('ler um perfil logado; criar, alterar (app 3.2 e welcomeDone) e apagar o próprio', async () => {
    await assertSucceeds(getDoc(doc(davi(), 'usuarios/ana')));
    await assertSucceeds(setDoc(doc(bia(), 'usuarios/bia'), { name: 'Bia', updatedAt: serverTimestamp() }, { merge: true }));
    await assertSucceeds(setDoc(doc(ana(), 'usuarios/ana'), { welcomeDone: true, updatedAt: serverTimestamp() }, { merge: true }));
    await assertSucceeds(setDoc(doc(davi(), 'usuarios/davi'), { welcomeDone: true }, { merge: true }));
    await assertSucceeds(deleteDoc(doc(ana(), 'usuarios/ana')));
  });
  test('negado: perfil de outra pessoa, sem entrar, listar, nome inválido, campo estranho', async () => {
    await assertFails(getDoc(doc(anonimo(), 'usuarios/ana')));
    await assertFails(getDocs(collection(ana(), 'usuarios')));
    await assertFails(setDoc(doc(bia(), 'usuarios/ana'), { name: 'Hacker', updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(bia(), 'usuarios/bia'), { name: 'x'.repeat(31) }));
    await assertFails(setDoc(doc(bia(), 'usuarios/bia'), { name: '' }));
    await assertFails(setDoc(doc(bia(), 'usuarios/bia'), { name: 'Bia', admin: true }));
    await assertFails(setDoc(doc(bia(), 'usuarios/bia'), { name: 'Bia', welcomeDone: 'sim' }));
    await assertFails(deleteDoc(doc(bia(), 'usuarios/ana')));
  });
});

// ---------------------------------------------------------------------------
describe('11. desafios (versão 2.0)', () => {
  test('os e-mails antigos leem e gravam; trazem a meta da 2.0 para a conta', async () => {
    const velha = env.authenticatedContext('velha', { email: 'email-dela@exemplo.com' }).firestore();
    await assertSucceeds(getDoc(doc(velha, 'desafios/2027')));
    await assertSucceeds(setDoc(doc(velha, 'desafios/2027'), { v: 1, goal: 30000 }));
    await assertSucceeds(updateDoc(doc(velha, 'metas/v2'), 'members', arrayUnion('velha')));
  });
  test('negado: outros e-mails', async () => {
    await assertFails(getDoc(doc(davi(), 'desafios/2027')));
    await assertFails(setDoc(doc(davi(), 'desafios/2027'), { v: 1 }));
    await assertFails(updateDoc(doc(davi(), 'metas/v2'), 'members', arrayUnion('davi')));
  });
});
