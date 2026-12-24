// QA 9: ataques às regras do Firestore com uma conta válida e o SDK na mão.
// Rodar: FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 NODE_PATH=/home/claude/tools/node_modules node --test tests/qa-9-regras.test.js
'use strict';

const PROJETO = process.env.PROJ || 'demo-q9';
const HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';

const fs = require('fs');
const path = require('path');
const { test, before, beforeEach, after, describe } = require('node:test');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, getDocs, writeBatch,
  arrayUnion, arrayRemove, deleteField, serverTimestamp, FieldPath, Timestamp
} = require('firebase/firestore');

const [host, port] = HOST.split(':');
const DIA = 86400000;
const ANTIGO1 = 'seu-email@exemplo.com';
const ANTIGO2 = 'email-dela@exemplo.com';
let env;

function ctx(uid, extra) {
  return env.authenticatedContext(uid, Object.assign({ email: 'q9-' + uid + '@exemplo.com', email_verified: true }, extra || {})).firestore();
}
const ana = () => ctx('ana');
const bia = () => ctx('bia');
const caio = () => ctx('caio');
const davi = () => ctx('davi');
const velho1 = () => ctx('velho1', { email: ANTIGO1 });
const velho2 = () => ctx('velho2', { email: ANTIGO2 });

function valores(n) { const v = []; for (let i = 1; i <= n; i++) v.push(i * 10); return v; }
function meta32(over) {
  return Object.assign({
    v: 3, name: 'Viagem', goal: 550, start: '2027-01-01', end: '2027-01-10', freq: 'daily',
    values: valores(10), marks: {}, createdAt: 1764000000000, owner: 'davi', members: ['davi'], updatedAt: serverTimestamp()
  }, over || {});
}
function metaSalva(over) {
  return Object.assign({
    v: 3, name: 'Viagem', goal: 550, start: '2027-01-01', end: '2027-01-10', freq: 'daily',
    values: valores(10), marks: { '1': { t: 1, by: 'ana' } },
    extras: { abc123: { v: 50, t: 2, by: 'bia', note: '' } },
    createdAt: 1, owner: 'ana', members: ['ana', 'bia', 'caio'], roles: { caio: 'view' }, quotas: { bia: 200, caio: 100 },
    updatedAt: Timestamp.fromMillis(1)
  }, over || {});
}
const COD = 'abcdefghijklmnopqrstuvwx';
async function semRegras(fn) { await env.withSecurityRulesDisabled(async (c) => { await fn(c.firestore()); }); }

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJETO,
    firestore: { host, port: Number(port), rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8') }
  });
});
beforeEach(async () => {
  await env.clearFirestore();
  await semRegras(async (db) => {
    await setDoc(doc(db, 'metas/m1'), metaSalva());
    await setDoc(doc(db, 'convites/' + COD), { metaId: 'm1', owner: 'ana', metaName: 'Viagem', ownerName: 'Ana', createdAt: 1, expiresAt: Date.now() + DIA });
  });
});
after(async () => { if (env) await env.cleanup(); });

describe('quem só acompanha não vira quem marca', () => {
  test('negado: tirar o próprio “só acompanha” ficando na meta', async () => {
    await assertFails(updateDoc(doc(caio(), 'metas/m1'), new FieldPath('roles', 'caio'), deleteField()));
    await assertFails(updateDoc(doc(caio(), 'metas/m1'), 'roles', deleteField()));
  });
  test('negado: apagar a própria cota ficando na meta', async () => {
    await assertFails(updateDoc(doc(bia(), 'metas/m1'), new FieldPath('quotas', 'bia'), deleteField(), 'updatedAt', serverTimestamp()));
  });
  test('permitido: sair limpando papel e cota (app 3.7) e sair só com members (app 3.2)', async () => {
    await assertSucceeds(updateDoc(doc(caio(), 'metas/m1'), 'members', arrayRemove('caio'), new FieldPath('roles', 'caio'), deleteField(), new FieldPath('quotas', 'caio'), deleteField()));
    await assertSucceeds(updateDoc(doc(bia(), 'metas/m1'), 'members', arrayRemove('bia')));
  });
});

describe('metas da 2.0 (fromV2) e o documento 2027', () => {
  test('negado: conta comum cria metas/2027 (com ou sem fromV2) ou qualquer meta com fromV2', async () => {
    await assertFails(setDoc(doc(davi(), 'metas/2027'), meta32({ fromV2: true })));
    await assertFails(setDoc(doc(davi(), 'metas/2027'), meta32()));
    await assertFails(setDoc(doc(davi(), 'metas/qualquer'), meta32({ fromV2: true })));
  });
  test('negado: dono comum liga fromV2 na própria meta', async () => {
    await assertSucceeds(setDoc(doc(davi(), 'metas/minha'), meta32()));
    await assertFails(updateDoc(doc(davi(), 'metas/minha'), 'fromV2', true));
  });
  test('ataque completo: e-mail antigo não cai na meta de outra pessoa', async () => {
    await assertFails(setDoc(doc(davi(), 'metas/2027'), meta32({ fromV2: true })));
    // a pessoa antiga cria a própria meta 2027 normalmente
    await assertSucceeds(setDoc(doc(velho1(), 'metas/2027'), meta32({ owner: 'velho1', members: ['velho1'], fromV2: true, createdAt: 1, freq: 'seq' })));
    await assertSucceeds(updateDoc(doc(velho2(), 'metas/2027'), 'members', arrayUnion('velho2')));
    await assertFails(getDoc(doc(davi(), 'metas/2027')));
  });
  test('permitido: dono comum apaga fromV2 (gravação completa sem o campo)', async () => {
    await semRegras(async (db) => { await setDoc(doc(db, 'metas/v2x'), metaSalva({ owner: 'ana', members: ['ana'], roles: {}, quotas: {}, fromV2: true })); });
    await assertSucceeds(updateDoc(doc(ana(), 'metas/v2x'), 'fromV2', deleteField()));
  });
  test('negado: id de meta fora do formato do app', async () => {
    await assertFails(setDoc(doc(davi(), 'metas/A"b<c>'), meta32()));
    await assertFails(setDoc(doc(davi(), 'metas/' + 'a'.repeat(41)), meta32()));
    await assertSucceeds(setDoc(doc(davi(), 'metas/abc123xyz0'), meta32()));
  });
});

describe('leituras e consultas', () => {
  test('negado: ler/listar metas, convites e perfis de outros', async () => {
    await assertFails(getDoc(doc(davi(), 'metas/m1')));
    await assertFails(getDocs(query(collection(davi(), 'metas'), where('owner', '==', 'ana'))));
    await assertFails(getDocs(collection(davi(), 'convites')));
    await assertFails(getDocs(query(collection(davi(), 'convites'), where('owner', '==', 'ana'))));
    await assertFails(getDocs(query(collection(davi(), 'convites'), where('metaId', '==', 'm1'))));
    await assertFails(getDocs(collection(davi(), 'usuarios')));
    await assertFails(getDocs(collection(davi(), 'desafios')));
  });
});

describe('participante tentando mexer onde não pode', () => {
  test('negado: quem marca muda owner, members, roles, quotas, values, goal, deletedAt, archivedAt, fromV2', async () => {
    const r = doc(bia(), 'metas/m1');
    await assertFails(updateDoc(r, 'owner', 'bia'));
    await assertFails(updateDoc(r, 'members', arrayUnion('davi')));
    await assertFails(updateDoc(r, 'members', arrayRemove('caio')));
    await assertFails(updateDoc(r, new FieldPath('roles', 'caio'), deleteField()));
    await assertFails(updateDoc(r, new FieldPath('quotas', 'bia'), 1));
    await assertFails(updateDoc(r, 'values', valores(9)));
    await assertFails(updateDoc(r, 'goal', 1));
    await assertFails(updateDoc(r, 'deletedAt', 5));
    await assertFails(updateDoc(r, 'archivedAt', 5));
    await assertFails(updateDoc(r, 'fromV2', true));
    await assertFails(updateDoc(r, 'name', ''));
    await assertFails(updateDoc(r, 'name', 'x'.repeat(41)));
  });
  test('negado: avulso de outra pessoa (apagar, alterar, lançar em nome dela)', async () => {
    await semRegras(async (db) => { await updateDoc(doc(db, 'metas/m1'), new FieldPath('extras', 'deana1'), { v: 5, t: 1, by: 'ana' }); });
    const r = doc(bia(), 'metas/m1');
    await assertFails(updateDoc(r, new FieldPath('extras', 'deana1'), deleteField()));
    await assertFails(updateDoc(r, new FieldPath('extras', 'abc123', 'v'), 999));
    await assertFails(updateDoc(r, new FieldPath('extras', 'novo1'), { v: 5, t: 1, by: 'ana' }));
    await assertFails(updateDoc(r, new FieldPath('extras', 'novo1'), { v: 0.001, t: 1, by: 'bia' }));
    await assertFails(updateDoc(r, new FieldPath('extras', 'novo1'), { v: 5, t: 1, by: 'bia', note: 'x'.repeat(61) }));
    await assertFails(updateDoc(r, new FieldPath('extras', 'NOVO'), { v: 5, t: 1, by: 'bia' }));
    await assertSucceeds(updateDoc(r, new FieldPath('extras', 'novo1'), { v: 5, t: 1, by: 'bia' }, 'updatedAt', serverTimestamp()));
  });
  test('negado: quem só acompanha marca, lança avulso ou renomeia', async () => {
    const r = doc(caio(), 'metas/m1');
    await assertFails(updateDoc(r, new FieldPath('marks', '2'), { t: 1, by: 'caio' }));
    await assertFails(updateDoc(r, new FieldPath('extras', 'x1'), { v: 5, t: 1, by: 'caio' }));
    await assertFails(updateDoc(r, 'name', 'Meu'));
  });
});

describe('entrar na meta', () => {
  test('negado: sem convite, convite inventado, levar outra pessoa, mudar papel ao entrar', async () => {
    await assertFails(updateDoc(doc(davi(), 'metas/m1'), 'members', arrayUnion('davi')));
    await assertFails(updateDoc(doc(davi(), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', 'x'.repeat(24)));
    await assertFails(updateDoc(doc(davi(), 'metas/m1'), 'members', arrayUnion('davi', 'edu'), 'lastInvite', COD));
    await assertFails(updateDoc(doc(davi(), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', COD, new FieldPath('quotas', 'davi'), 1));
    await assertSucceeds(updateDoc(doc(davi(), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', COD));
  });
  test('negado: entrar com e-mail antigo numa meta comum (sem fromV2)', async () => {
    await assertFails(updateDoc(doc(velho1(), 'metas/m1'), 'members', arrayUnion('velho1')));
  });
  test('negado: convite de 30 dias e convite para meta alheia', async () => {
    const c = { metaId: 'm1', owner: 'davi', metaName: 'X', ownerName: 'D', createdAt: 1, expiresAt: Date.now() + DIA };
    await assertFails(setDoc(doc(davi(), 'convites/' + 'z'.repeat(24)), c));
    await assertFails(setDoc(doc(ana(), 'convites/' + 'y'.repeat(24)), Object.assign({}, c, { owner: 'ana', expiresAt: Date.now() + 30 * DIA })));
    await assertFails(deleteDoc(doc(davi(), 'convites/' + COD)));
    await assertFails(deleteDoc(doc(bia(), 'convites/' + COD)));
  });
  test('dono apaga convite de meta que já não existe', async () => {
    await semRegras(async (db) => { await setDoc(doc(db, 'convites/' + 'o'.repeat(24)), { metaId: 'sumiu', owner: 'ana', metaName: 'X', ownerName: 'A', createdAt: 1, expiresAt: Date.now() + DIA }); });
    await assertSucceeds(deleteDoc(doc(ana(), 'convites/' + 'o'.repeat(24))));
  });
});

describe('perfis e desafios', () => {
  test('negado: perfil de outra pessoa; desafios com outro e-mail', async () => {
    await assertFails(setDoc(doc(davi(), 'usuarios/ana'), { name: 'Hack' }));
    await assertFails(setDoc(doc(davi(), 'usuarios/davi'), { name: 'D', admin: true }));
    await assertFails(getDoc(doc(davi(), 'desafios/2027')));
    await assertFails(setDoc(doc(davi(), 'desafios/2027'), { v: 1 }));
    await assertFails(getDoc(doc(ctx('x', { email: 'SEU-EMAIL@EXEMPLO.COM.br' }), 'desafios/2027')));
    await assertSucceeds(getDoc(doc(velho1(), 'desafios/2027')));
  });
});

describe('marcações de quem marca', () => {
  test('permitido: marcar um em nome próprio, desmarcar de outra pessoa, renomear', async () => {
    const r = doc(bia(), 'metas/m1');
    await assertSucceeds(updateDoc(r, new FieldPath('marks', '2'), { t: Date.now(), by: 'bia' }, 'updatedAt', serverTimestamp()));
    await assertSucceeds(updateDoc(r, new FieldPath('marks', '1'), deleteField(), 'updatedAt', serverTimestamp()));
    await assertSucceeds(updateDoc(r, 'name', 'Nova', 'updatedAt', serverTimestamp()));
    await assertSucceeds(updateDoc(r, new FieldPath('marks', '10'), { t: 1, by: 'bia' }));
  });
  test('negado: marcar em nome de outra pessoa, trocar o autor, dado enorme, posição inválida, vários de uma vez', async () => {
    const r = doc(bia(), 'metas/m1');
    await assertFails(updateDoc(r, new FieldPath('marks', '2'), { t: 1, by: 'ana' }));
    await assertFails(updateDoc(r, new FieldPath('marks', '1'), { t: 1, by: 'bia' }));
    await assertFails(updateDoc(r, new FieldPath('marks', '2'), { t: 1, by: 'bia', lixo: 'x'.repeat(500000) }));
    await assertFails(updateDoc(r, new FieldPath('marks', '2'), 'x'.repeat(500000)));
    await assertFails(updateDoc(r, new FieldPath('marks', '11'), { t: 1, by: 'bia' }));
    await assertFails(updateDoc(r, new FieldPath('marks', '0'), { t: 1, by: 'bia' }));
    await assertFails(updateDoc(r, new FieldPath('marks', 'abc'), { t: 1, by: 'bia' }));
    await assertFails(updateDoc(r, new FieldPath('marks', '2'), { t: 1, by: 'bia' }, new FieldPath('marks', '3'), { t: 1, by: 'bia' }));
  });
  test('quadro 2027 (e-mails antigos): várias marcações guardadas no aparelho de uma vez', async () => {
    await semRegras(async (db) => { await setDoc(doc(db, 'metas/2027'), metaSalva({ owner: 'velho1', members: ['velho1', 'velho2'], roles: {}, quotas: {}, fromV2: true, extras: {} })); });
    await assertSucceeds(updateDoc(doc(velho2(), 'metas/2027'), new FieldPath('marks', '2'), { t: 1, by: 'velho2' }, new FieldPath('marks', '3'), { t: 1, by: 'velho2' }, 'updatedAt', serverTimestamp()));
  });
});

describe('convites: outro dono, vencido, uso único reusado', () => {
  test('negado: convite de quem já não é dono (meta passada adiante) e convite vencido', async () => {
    await semRegras(async (db) => {
      await setDoc(doc(db, 'convites/' + 'd'.repeat(24)), { metaId: 'm1', owner: 'bia', metaName: 'V', ownerName: 'B', createdAt: 1, expiresAt: Date.now() + DIA });
      await setDoc(doc(db, 'convites/' + 'v'.repeat(24)), { metaId: 'm1', owner: 'ana', metaName: 'V', ownerName: 'A', createdAt: 1, expiresAt: Date.now() - 1 });
    });
    await assertFails(updateDoc(doc(davi(), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', 'd'.repeat(24)));
    await assertFails(updateDoc(doc(davi(), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', 'v'.repeat(24)));
  });
  test('uso único: entra uma vez (apagando o convite); a segunda pessoa não entra', async () => {
    const U = 'u'.repeat(24);
    await semRegras(async (db) => { await setDoc(doc(db, 'convites/' + U), { metaId: 'm1', owner: 'ana', metaName: 'V', ownerName: 'A', createdAt: 1, expiresAt: Date.now() + DIA, oneUse: true }); });
    const d = davi();
    const b1 = writeBatch(d);
    b1.update(doc(d, 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', U);
    b1.delete(doc(d, 'convites/' + U));
    await assertSucceeds(b1.commit());
    const edu = ctx('edu');
    await assertFails(updateDoc(doc(edu, 'metas/m1'), 'members', arrayUnion('edu'), 'lastInvite', U));
    const b2 = writeBatch(edu);
    b2.update(doc(edu, 'metas/m1'), 'members', arrayUnion('edu'), 'lastInvite', U);
    b2.delete(doc(edu, 'convites/' + U));
    await assertFails(b2.commit());
  });
  test('negado: apagar convite de uso único alheio sem entrar, ou entrando com outro convite', async () => {
    const U = 'w'.repeat(24);
    await semRegras(async (db) => { await setDoc(doc(db, 'convites/' + U), { metaId: 'm1', owner: 'ana', metaName: 'V', ownerName: 'A', createdAt: 1, expiresAt: Date.now() + DIA, oneUse: true }); });
    await assertFails(deleteDoc(doc(davi(), 'convites/' + U)));
    const d = davi();
    const b = writeBatch(d);
    b.update(doc(d, 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', COD);
    b.delete(doc(d, 'convites/' + U));
    await assertFails(b.commit());
  });
});
