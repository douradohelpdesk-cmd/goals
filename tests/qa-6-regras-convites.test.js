// Agente 6: ataques diretos às regras na área de convites, entrada e saída (Firestore Emulator, projeto demo-q6).
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-6-regras-convites.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, getDocs, writeBatch, arrayUnion, arrayRemove, Timestamp } = require('firebase/firestore');

const PROJ = 'demo-q6';
const DIA = 86400000;
let ok = 0, bad = 0;
async function t(name, p) {
  try { await p; ok++; console.log('  ok   ' + name); } catch (e) { bad++; console.log('  FALHOU ' + name + ': ' + String(e.message).split('\n')[0]); }
}
function valores(n) { const v = []; for (let i = 1; i <= n; i++) v.push(i * 10); return v; }
function meta(over) {
  return Object.assign({ v: 3, name: 'Viagem', goal: 550, start: '2027-01-01', end: '2027-01-10', freq: 'daily', values: valores(10), marks: {},
    createdAt: 1, owner: 'ana', members: ['ana', 'bia'], updatedAt: Timestamp.fromMillis(1) }, over || {});
}
const C = 'c'.repeat(24), C1 = 'u'.repeat(24), CX = 'x'.repeat(24), CB = 'b'.repeat(24);
function convite(over) { return Object.assign({ metaId: 'm1', owner: 'ana', metaName: 'Viagem', ownerName: 'Ana', createdAt: Date.now(), expiresAt: Date.now() + 7 * DIA }, over || {}); }

(async () => {
  const env = await initializeTestEnvironment({ projectId: PROJ, firestore: { host: '127.0.0.1', port: 8080, rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8') } });
  const ctx = (uid, v) => env.authenticatedContext(uid, { email: uid + '@exemplo.com', email_verified: v !== false }).firestore();
  async function seed(extra) {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'metas/m1'), meta(extra && extra.meta));
      await setDoc(doc(db, 'metas/m2'), meta({ name: 'Outra', members: ['ana'] }));
      await setDoc(doc(db, 'convites/' + C), convite());
      await setDoc(doc(db, 'convites/' + C1), convite({ oneUse: true }));
      await setDoc(doc(db, 'convites/' + CX), convite({ expiresAt: Date.now() - 1000 }));
      await setDoc(doc(db, 'convites/' + CB), convite({ metaId: 'm2' }));
    });
  }

  console.log('# entrar');
  await seed();
  await t('davi entra com convite válido', assertSucceeds(updateDoc(doc(ctx('davi'), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', C)));
  await seed();
  await t('sem e-mail confirmado: negado', assertFails(updateDoc(doc(ctx('davi', false), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', C)));
  await t('sem convite: negado', assertFails(updateDoc(doc(ctx('davi'), 'metas/m1'), 'members', arrayUnion('davi'))));
  await t('convite vencido: negado', assertFails(updateDoc(doc(ctx('davi'), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', CX)));
  await t('convite de outra meta: negado', assertFails(updateDoc(doc(ctx('davi'), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', CB)));
  await t('código inexistente: negado', assertFails(updateDoc(doc(ctx('davi'), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', 'z'.repeat(24))));
  await t('entrar levando outra pessoa junto: negado', assertFails(updateDoc(doc(ctx('davi'), 'metas/m1'), 'members', arrayUnion('davi', 'eva'), 'lastInvite', C)));
  await t('colocar outra pessoa (não a si mesmo): negado', assertFails(updateDoc(doc(ctx('davi'), 'metas/m1'), 'members', arrayUnion('eva'), 'lastInvite', C)));
  await t('entrar e marcar junto: negado', assertFails(updateDoc(doc(ctx('davi'), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', C, 'marks', { '1': { t: 1, by: 'davi' } })));
  await t('entrar tirando alguém: negado', assertFails(updateDoc(doc(ctx('davi'), 'metas/m1'), 'members', ['ana', 'davi'], 'lastInvite', C)));
  await t('uso único sem apagar o convite: negado', assertFails(updateDoc(doc(ctx('davi'), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', C1)));
  {
    const db = ctx('davi'); const b = writeBatch(db);
    b.update(doc(db, 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', C1); b.delete(doc(db, 'convites/' + C1));
    await t('uso único com lote (entra e apaga): permitido', assertSucceeds(b.commit()));
  }
  {
    const db = ctx('eva'); const b = writeBatch(db);
    b.update(doc(db, 'metas/m1'), 'members', arrayUnion('eva'), 'lastInvite', C1); b.delete(doc(db, 'convites/' + C1));
    await t('uso único pela segunda pessoa: negado', assertFails(b.commit()));
  }
  await seed();
  await t('quem não entra não apaga convite de uso único', assertFails(deleteDoc(doc(ctx('davi'), 'convites/' + C1))));
  await t('participante (bia) não apaga convite de uso único', assertFails(deleteDoc(doc(ctx('bia'), 'convites/' + C1))));
  await t('participante (bia) não apaga convite comum', assertFails(deleteDoc(doc(ctx('bia'), 'convites/' + C))));
  await seed({ meta: { deletedAt: Date.now() } });
  await t('meta na lixeira: entrada negada', assertFails(updateDoc(doc(ctx('davi'), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', C)));
  const vinte = ['ana']; for (let i = 1; i < 20; i++) vinte.push('p' + i);
  await seed({ meta: { members: vinte } });
  await t('21ª pessoa: negado', assertFails(updateDoc(doc(ctx('davi'), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', C)));
  await seed({ meta: { members: vinte.slice(0, 19) } });
  await t('20ª pessoa: permitido', assertSucceeds(updateDoc(doc(ctx('davi'), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', C)));

  console.log('# convites');
  await seed();
  await t('ler convite pelo código logado', assertSucceeds(getDoc(doc(ctx('davi'), 'convites/' + C))));
  await t('ler convite sem login: negado', assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'convites/' + C))));
  await t('listar convites da ana sendo bia: negado', assertFails(getDocs(query(collection(ctx('bia'), 'convites'), where('owner', '==', 'ana')))));
  await t('listar todos: negado', assertFails(getDocs(collection(ctx('ana'), 'convites'))));
  await t('ana lista os próprios', assertSucceeds(getDocs(query(collection(ctx('ana'), 'convites'), where('owner', '==', 'ana')))));
  await t('bia cria convite da meta da ana: negado', assertFails(setDoc(doc(ctx('bia'), 'convites/' + 'q'.repeat(24)), convite({ owner: 'bia', ownerName: 'Bia' }))));
  await t('bia cria convite fingindo ser a ana: negado', assertFails(setDoc(doc(ctx('bia'), 'convites/' + 'q'.repeat(24)), convite())));
  await t('convite com validade de 30 dias: negado', assertFails(setDoc(doc(ctx('ana'), 'convites/' + 'q'.repeat(24)), convite({ expiresAt: Date.now() + 30 * DIA }))));
  await t('código curto: negado', assertFails(setDoc(doc(ctx('ana'), 'convites/abc'), convite())));
  await t('alterar convite (estender validade): negado', assertFails(updateDoc(doc(ctx('ana'), 'convites/' + C), 'expiresAt', Date.now() + 8 * DIA)));
  await t('ana cancela o próprio convite', assertSucceeds(deleteDoc(doc(ctx('ana'), 'convites/' + C))));

  console.log('# remover, sair, passar a meta');
  await seed({ meta: { members: ['ana', 'bia', 'caio'] } });
  await t('bia remove caio: negado', assertFails(updateDoc(doc(ctx('bia'), 'metas/m1'), 'members', arrayRemove('caio'))));
  await t('bia vira dona: negado', assertFails(updateDoc(doc(ctx('bia'), 'metas/m1'), 'owner', 'bia')));
  await t('bia tira a ana (dona): negado', assertFails(updateDoc(doc(ctx('bia'), 'metas/m1'), 'members', arrayRemove('ana'))));
  await t('ana adiciona davi direto: negado', assertFails(updateDoc(doc(ctx('ana'), 'metas/m1'), 'members', arrayUnion('davi'))));
  await t('ana tenta sair sendo dona (ficaria sem dono na lista): negado', assertFails(updateDoc(doc(ctx('ana'), 'metas/m1'), 'members', arrayRemove('ana'))));
  await t('bia sai sozinha', assertSucceeds(updateDoc(doc(ctx('bia'), 'metas/m1'), 'members', arrayRemove('bia'))));
  await t('ana remove caio', assertSucceeds(updateDoc(doc(ctx('ana'), 'metas/m1'), 'members', arrayRemove('caio'))));
  await t('caio removido não lê a meta', assertFails(getDoc(doc(ctx('caio'), 'metas/m1'))));
  await t('caio removido volta com o link comum ainda válido (as regras permitem)', assertSucceeds(updateDoc(doc(ctx('caio'), 'metas/m1'), 'members', arrayUnion('caio'), 'lastInvite', C)));
  await seed();
  await t('ana passa a meta para quem não participa: negado', assertFails(updateDoc(doc(ctx('ana'), 'metas/m1'), 'owner', 'davi')));
  await t('ana passa a meta para bia', assertSucceeds(updateDoc(doc(ctx('ana'), 'metas/m1'), 'owner', 'bia')));
  await t('depois: convite antigo da ana não serve para entrar', assertFails(updateDoc(doc(ctx('davi'), 'metas/m1'), 'members', arrayUnion('davi'), 'lastInvite', C)));
  await t('depois: ana não cria convite', assertFails(setDoc(doc(ctx('ana'), 'convites/' + 'q'.repeat(24)), convite())));
  await t('depois: ana ainda apaga o convite antigo dela', assertSucceeds(deleteDoc(doc(ctx('ana'), 'convites/' + C))));
  await t('depois: bia (nova dona) apaga convite antigo da ana', assertSucceeds(deleteDoc(doc(ctx('bia'), 'convites/' + C1))));
  await t('depois: bia cria convite', assertSucceeds(setDoc(doc(ctx('bia'), 'convites/' + 'q'.repeat(24)), convite({ owner: 'bia', ownerName: 'Bia' }))));

  await env.cleanup();
  console.log('\n' + ok + ' ok, ' + bad + ' falha(s)');
  process.exit(bad ? 1 : 0);
})();
