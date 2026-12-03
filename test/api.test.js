import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createApp, createMemoryStore } from "../src/app.js";

let server;
let baseUrl;

before(async () => {
  const app = createApp(createMemoryStore());
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
});

test("健康检查返回服务状态", async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "ok",
    service: "meeting-room-api"
  });
});

test("可以查询会议室并创建预约", async () => {
  const roomsResponse = await fetch(
    `${baseUrl}/api/rooms?date=2035-06-15&startTime=10:00&endTime=11:00`
  );
  const roomsBody = await roomsResponse.json();
  assert.equal(roomsResponse.status, 200);
  assert.equal(roomsBody.rooms.length, 4);
  assert.equal(roomsBody.rooms.every((room) => room.available), true);

  const createResponse = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      roomId: "haitang",
      date: "2035-06-15",
      startTime: "10:00",
      endTime: "11:00",
      organizer: "测试用户",
      title: "项目评审"
    })
  });
  const createBody = await createResponse.json();

  assert.equal(createResponse.status, 201);
  assert.equal(createBody.reservation.roomName, "海棠厅");

  const listResponse = await fetch(`${baseUrl}/api/reservations?date=2035-06-15`);
  const listBody = await listResponse.json();
  assert.equal(listBody.reservations.length, 1);
  assert.equal(listBody.reservations[0].title, "项目评审");
});

test("拒绝同一会议室的重叠预约", async () => {
  const response = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      roomId: "haitang",
      date: "2035-06-15",
      startTime: "10:30",
      endTime: "11:30",
      organizer: "另一用户",
      title: "冲突会议"
    })
  });
  const body = await response.json();

  assert.equal(response.status, 409);
  assert.match(body.error, /已被预约/);
});

test("拒绝不合法的时间段", async () => {
  const response = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      roomId: "xinghe",
      date: "2035-06-16",
      startTime: "12:00",
      endTime: "11:00",
      organizer: "测试用户",
      title: "错误时间"
    })
  });

  assert.equal(response.status, 400);
});

test("取消预约后时段释放且不影响其他预约", async () => {
  const createFirst = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      roomId: "yunshan",
      date: "2035-07-01",
      startTime: "09:00",
      endTime: "10:00",
      organizer: "用户甲",
      title: "将被取消的会议"
    })
  });
  const first = (await createFirst.json()).reservation;
  assert.equal(createFirst.status, 201);

  const createSecond = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      roomId: "yunshan",
      date: "2035-07-01",
      startTime: "11:00",
      endTime: "12:00",
      organizer: "用户乙",
      title: "保留的会议"
    })
  });
  const second = (await createSecond.json()).reservation;
  assert.equal(createSecond.status, 201);

  const occupied = await fetch(
    `${baseUrl}/api/rooms?date=2035-07-01&startTime=09:00&endTime=10:00`
  );
  const occupiedBody = await occupied.json();
  const yunshanBefore = occupiedBody.rooms.find((room) => room.id === "yunshan");
  assert.equal(yunshanBefore.available, false);

  const deleteResponse = await fetch(`${baseUrl}/api/reservations/${first.id}`, {
    method: "DELETE"
  });
  assert.equal(deleteResponse.status, 204);
  assert.equal(await deleteResponse.text(), "");

  const released = await fetch(
    `${baseUrl}/api/rooms?date=2035-07-01&startTime=09:00&endTime=10:00`
  );
  const releasedBody = await released.json();
  const yunshanAfter = releasedBody.rooms.find((room) => room.id === "yunshan");
  assert.equal(yunshanAfter.available, true);

  const listResponse = await fetch(`${baseUrl}/api/reservations?date=2035-07-01`);
  const listBody = await listResponse.json();
  assert.equal(listBody.reservations.length, 1);
  assert.equal(listBody.reservations[0].id, second.id);
  assert.equal(listBody.reservations[0].title, "保留的会议");

  const recreateResponse = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      roomId: "yunshan",
      date: "2035-07-01",
      startTime: "09:00",
      endTime: "10:00",
      organizer: "用户丙",
      title: "重新预约同一时段"
    })
  });
  assert.equal(recreateResponse.status, 201);
  const recreated = (await recreateResponse.json()).reservation;

  const cleanup = await fetch(`${baseUrl}/api/reservations/${recreated.id}`, {
    method: "DELETE"
  });
  assert.equal(cleanup.status, 204);
});

test("取消不存在的预约返回 404", async () => {
  const response = await fetch(
    `${baseUrl}/api/reservations/00000000-0000-4000-8000-000000000000`,
    { method: "DELETE" }
  );
  const body = await response.json();

  assert.equal(response.status, 404);
  assert.equal(body.error, "预约不存在或已取消");
});

test("重复取消同一预约第二次返回 404", async () => {
  const createResponse = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      roomId: "chaoxi",
      date: "2035-07-02",
      startTime: "14:00",
      endTime: "15:00",
      organizer: "测试用户",
      title: "重复取消会议"
    })
  });
  const { reservation } = await createResponse.json();

  const firstDelete = await fetch(`${baseUrl}/api/reservations/${reservation.id}`, {
    method: "DELETE"
  });
  assert.equal(firstDelete.status, 204);

  const secondDelete = await fetch(`${baseUrl}/api/reservations/${reservation.id}`, {
    method: "DELETE"
  });
  const body = await secondDelete.json();

  assert.equal(secondDelete.status, 404);
  assert.equal(body.error, "预约不存在或已取消");
});

test("取消预约时 ID 格式不合法返回 400", async () => {
  const response = await fetch(`${baseUrl}/api/reservations/not-a-uuid`, {
    method: "DELETE"
  });
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.match(body.error, /格式不合法/);
  assert.equal("stack" in body, false);
});

test("取消预约时 ID 缺失返回 400", async () => {
  const response = await fetch(`${baseUrl}/api/reservations/`, {
    method: "DELETE"
  });
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.match(body.error, /格式不合法/);
});
