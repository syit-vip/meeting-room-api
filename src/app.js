import crypto from "node:crypto";
import express from "express";

export const rooms = [
  {
    id: "haitang",
    name: "海棠厅",
    floor: "3F · 东区",
    capacity: 6,
    equipment: ["4K 电视", "白板", "视频会议"],
    color: "mint"
  },
  {
    id: "xinghe",
    name: "星河厅",
    floor: "5F · 中庭",
    capacity: 12,
    equipment: ["投影", "拾音阵列", "视频会议"],
    color: "blue"
  },
  {
    id: "yunshan",
    name: "云杉间",
    floor: "2F · 西区",
    capacity: 4,
    equipment: ["显示器", "白板"],
    color: "violet"
  },
  {
    id: "chaoxi",
    name: "潮汐厅",
    floor: "6F · 南区",
    capacity: 20,
    equipment: ["双屏投影", "无线麦克风", "视频会议"],
    color: "coral"
  }
];

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createMemoryStore() {
  return { reservations: [] };
}

function timeToMinutes(value) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function overlaps(firstStart, firstEnd, secondStart, secondEnd) {
  return timeToMinutes(firstStart) < timeToMinutes(secondEnd)
    && timeToMinutes(secondStart) < timeToMinutes(firstEnd);
}

function validateSlot(date, startTime, endTime) {
  if (!datePattern.test(date ?? "")) {
    return "日期必须使用 YYYY-MM-DD 格式";
  }
  if (!timePattern.test(startTime ?? "") || !timePattern.test(endTime ?? "")) {
    return "开始和结束时间必须使用 HH:mm 格式";
  }
  if (timeToMinutes(startTime) >= timeToMinutes(endTime)) {
    return "结束时间必须晚于开始时间";
  }
  return null;
}

function hasConflict(reservations, roomId, date, startTime, endTime) {
  return reservations.some((reservation) => (
    reservation.roomId === roomId
    && reservation.date === date
    && overlaps(startTime, endTime, reservation.startTime, reservation.endTime)
  ));
}

function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function createApp(store = createMemoryStore()) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "32kb" }));

  app.get("/api/health", (_request, response) => {
    response.json({ status: "ok", service: "meeting-room-api" });
  });

  app.get("/api/rooms", (request, response) => {
    const { date, startTime, endTime } = request.query;
    const hasAnySlotField = date || startTime || endTime;

    if (hasAnySlotField) {
      const error = validateSlot(date, startTime, endTime);
      if (error) {
        return response.status(400).json({ error });
      }
    }

    const result = rooms.map((room) => ({
      ...room,
      available: hasAnySlotField
        ? !hasConflict(store.reservations, room.id, date, startTime, endTime)
        : true
    }));

    return response.json({ rooms: result });
  });

  app.get("/api/reservations", (request, response) => {
    const { date } = request.query;
    if (date && !datePattern.test(date)) {
      return response.status(400).json({ error: "日期必须使用 YYYY-MM-DD 格式" });
    }

    const result = store.reservations
      .filter((reservation) => !date || reservation.date === date)
      .sort((first, second) => first.startTime.localeCompare(second.startTime));

    return response.json({ reservations: result });
  });

  app.post("/api/reservations", (request, response) => {
    const roomId = cleanText(request.body?.roomId);
    const date = cleanText(request.body?.date);
    const startTime = cleanText(request.body?.startTime);
    const endTime = cleanText(request.body?.endTime);
    const organizer = cleanText(request.body?.organizer);
    const title = cleanText(request.body?.title);
    const room = rooms.find((candidate) => candidate.id === roomId);

    if (!room) {
      return response.status(404).json({ error: "会议室不存在" });
    }

    const slotError = validateSlot(date, startTime, endTime);
    if (slotError) {
      return response.status(400).json({ error: slotError });
    }
    if (organizer.length < 2 || organizer.length > 30) {
      return response.status(400).json({ error: "预约人姓名长度应为 2–30 个字符" });
    }
    if (title.length < 2 || title.length > 60) {
      return response.status(400).json({ error: "会议主题长度应为 2–60 个字符" });
    }
    if (hasConflict(store.reservations, roomId, date, startTime, endTime)) {
      return response.status(409).json({
        error: `${room.name} 在该时段已被预约，请选择其他时间或会议室`
      });
    }

    const reservation = {
      id: crypto.randomUUID(),
      roomId,
      roomName: room.name,
      date,
      startTime,
      endTime,
      organizer,
      title,
      createdAt: new Date().toISOString()
    };
    store.reservations.push(reservation);

    return response.status(201).json({ reservation });
  });

  function deleteReservationHandler(request, response) {
    const { reservationId } = request.params;

    if (!uuidPattern.test(reservationId ?? "")) {
      return response.status(400).json({ error: "预约 ID 格式不合法" });
    }

    const index = store.reservations.findIndex(
      (reservation) => reservation.id === reservationId
    );
    if (index === -1) {
      return response.status(404).json({ error: "预约不存在或已取消" });
    }

    store.reservations.splice(index, 1);
    return response.status(204).end();
  }

  app.delete(
    ["/api/reservations/:reservationId", "/api/reservations"],
    deleteReservationHandler
  );

  app.use((error, _request, response, _next) => {
    if (error instanceof SyntaxError && "body" in error) {
      return response.status(400).json({ error: "请求体不是合法 JSON" });
    }
    console.error(error);
    return response.status(500).json({ error: "服务暂时不可用" });
  });

  return app;
}
