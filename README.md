# Meeting Room API

会议室预约演示项目的 API 仓库，提供会议室查询、预约创建、预约列表和时间冲突校验。

## 本地运行

```bash
npm install
npm start
```

API 默认监听 `http://localhost:3000`。

## 验证

```bash
npm run check
npm test
```

## 接口

- `GET /api/health`
- `GET /api/rooms?date=YYYY-MM-DD&startTime=HH:mm&endTime=HH:mm`
- `GET /api/reservations?date=YYYY-MM-DD`
- `POST /api/reservations`
- `DELETE /api/reservations/{reservationId}`

当前数据保存在进程内存中，仅用于 LoopForge 多仓教程演示。容器重启后预约记录会重置。
