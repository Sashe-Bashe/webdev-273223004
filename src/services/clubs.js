// Clubs and who belongs to them. Whoever creates a club is its organiser.
import { textField, badRequest, conflict, notFound, toId } from '../errors.js';
import * as clubs from '../data/clubs.js';
import { requireUser } from './auth.js';

export const list = (db, user) => clubs.list(db, user?.id);

export async function create(db, user, { name, description }) {
  requireUser(user);
  const clean = { name: textField(name).trim(), description: textField(description).trim() };
  if (clean.name.length < 3 || clean.name.length > 60) throw badRequest('A club name is 3 to 60 characters long.');
  if (clean.description.length > 500) throw badRequest('Keep the club description under 500 characters.');
  return db.tx(async (t) => {
    if (await clubs.byName(t, clean.name)) throw conflict('A club with this name already exists.');
    const club = await clubs.create(t, clean);
    await clubs.addMember(t, { clubId: club.id, userId: user.id, role: 'organiser' });
    return { ...club, myRole: 'organiser', memberCount: 1 };
  });
}

async function existing(db, clubId) {
  const club = await clubs.byId(db, toId(clubId, 'That club'));
  if (!club) throw notFound('That club does not exist.');
  return club;
}

export async function join(db, user, clubId) {
  requireUser(user);
  const club = await existing(db, clubId);
  if (await clubs.role(db, club.id, user.id)) throw conflict('You are already in this club.');
  await clubs.addMember(db, { clubId: club.id, userId: user.id, role: 'member' });
  return { clubId: club.id, role: 'member' };
}

export async function leave(db, user, clubId) {
  requireUser(user);
  await db.tx(async (t) => {
    const club = await clubs.lockForUpdate(t, toId(clubId, 'That club'));
    if (!club) throw notFound('That club does not exist.');
    const role = await clubs.role(t, club.id, user.id);
    if (!role) throw notFound('You are not in this club.');
    if (role === 'organiser' && (await clubs.organiserCount(t, club.id)) === 1) {
      throw conflict('You are the only organiser, so the club would have nobody to run it.');
    }
    await clubs.removeMember(t, club.id, user.id);
  });
}

export const organisedBy = (db, user) => clubs.organisedBy(db, requireUser(user).id);
