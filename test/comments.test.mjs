import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createCommentStore } from "../comments.mjs";

test("comment store creates, lists and removes node comments", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-comments-"));
  const store = createCommentStore(join(directory, "comments.sqlite"));
  const nodeKey = "a".repeat(64);
  try {
    const first = store.create({ nodeKey, text: "První komentář", author: "Petr" }, 1000);
    const second = store.create({ nodeKey, text: "Druhý komentář" }, 2000);
    assert.equal(first.author, "Petr");
    assert.equal(second.author, "");
    assert.equal(store.count(), 2);
    assert.equal(store.countForNode(nodeKey), 2);
    assert.equal(store.countForNode("d".repeat(64)), 0);
    assert.deepEqual(store.list(nodeKey).map((comment) => comment.text), ["Druhý komentář", "První komentář"]);
    assert.equal(store.remove(first.id), true);
    assert.equal(store.count(), 1);
    assert.equal(store.countForNode(nodeKey), 1);
    assert.equal(store.remove(first.id), false);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("comment store validates node key and text length", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-comments-"));
  const store = createCommentStore(join(directory, "comments.sqlite"));
  try {
    assert.equal(store.create({ nodeKey: "short", text: "Text" }), null);
    assert.equal(store.create({ nodeKey: "b".repeat(64), text: "x" }), null);
    assert.equal(store.create({ nodeKey: "b".repeat(64), text: "x".repeat(501) }), null);
    assert.ok(store.create({ nodeKey: "b".repeat(64), text: "x".repeat(500) }));
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("photo comments stay separate from node comments and can be reported only on their photo", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-comments-"));
  const store = createCommentStore(join(directory, "comments.sqlite"));
  const nodeKey = "a".repeat(64);
  const photoId = "12345678-1234-1234-1234-123456789012";
  const otherPhotoId = "22345678-1234-1234-1234-123456789012";
  try {
    const node = store.create({ nodeKey, text: "Nod" }, 1000);
    const photo = store.create({ nodeKey, photoId, text: "Fotka" }, 2000);
    store.create({ photoId: otherPhotoId, text: "Jiná fotka" }, 3000);
    assert.deepEqual(store.list(nodeKey), [node]);
    assert.equal(store.countForNode(nodeKey), 1);
    assert.deepEqual(store.listForPhoto(photoId), { comments: [photo], total: 1 });
    assert.equal(store.reportPhotoComment(otherPhotoId, photo.id, 4000), false);
    assert.equal(store.reportPhotoComment(photoId, photo.id, 4000), true);
    assert.equal(store.listAdmin()[0].reportedAt, 4000);
    assert.equal(store.listForPhoto(photoId).comments[0].reportedAt, undefined);
    assert.equal(store.remove(photo.id), true);
    assert.equal(store.listForPhoto(photoId).total, 0);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("comment store prunes old rows over the limit", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-comments-"));
  const store = createCommentStore(join(directory, "comments.sqlite"));
  const nodeKey = "c".repeat(64);
  try {
    for (let index = 0; index < 5; index += 1) {
      store.create({ nodeKey, text: `Komentář ${index}` }, 1000 + index);
    }
    assert.equal(store.pruneTo(3), 2);
    assert.equal(store.count(), 3);
    assert.deepEqual(store.list(nodeKey).map((comment) => comment.text), ["Komentář 4", "Komentář 3", "Komentář 2"]);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
