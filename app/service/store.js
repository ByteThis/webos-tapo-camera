'use strict';
// Cameras and settings, in one file that only the helper's user can read.
const fs = require('fs');

class Store {
  constructor(file) {
    this.file = file;
    this.data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { tiles: 4, cameras: [] };
  }

  get cameras() {
    return this.data.cameras;
  }

  get tiles() {
    return this.data.tiles;
  }

  // The chosen layout for each number of cameras.
  get layouts() {
    return this.data.layouts || {};
  }

  // The Tapo account: email and access keys, never the password.
  get account() {
    return this.data.account || null;
  }

  camera(id) {
    return this.data.cameras.find((camera) => camera.id === id);
  }

  put(camera) {
    const index = this.data.cameras.findIndex((other) => other.id === camera.id);
    if (index < 0) this.data.cameras.push(camera);
    else this.data.cameras[index] = camera;
    this.write();
  }

  remove(id) {
    this.data.cameras = this.data.cameras.filter((camera) => camera.id !== id);
    this.write();
  }

  // Takes the ids of all cameras in their new order.
  setOrder(ids) {
    const cameras = ids.map((id) => this.camera(id));
    if (cameras.includes(undefined) || ids.length !== this.cameras.length || new Set(ids).size !== ids.length) return false;
    this.data.cameras = cameras;
    this.write();
    return true;
  }

  setLayout(count, big) {
    this.data.layouts = { ...this.layouts, [count]: big };
    this.write();
  }

  setTiles(tiles) {
    this.data.tiles = tiles;
    this.write();
  }

  setAccount(account) {
    this.data.account = account;
    this.write();
  }

  // Write a new file, then swap it in. A power cut cannot leave half a file.
  write() {
    const next = this.file + '.new';
    const fd = fs.openSync(next, 'w', 0o600);
    fs.writeSync(fd, JSON.stringify(this.data));
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fs.renameSync(next, this.file);
  }
}

module.exports = { Store };
