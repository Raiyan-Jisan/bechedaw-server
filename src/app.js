import express from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { errorHandler, notFoundHandler } from "./middlewares/errorHandler.js";
import healthRouter from "./modules/health/route.js";
import usersRouter from "./modules/users/route.js";
import uploadsRouter from "./modules/uploads/route.js";
import categoriesRouter from "./modules/categories/route.js";
import listingsRouter from "./modules/listings/route.js";
import ordersRouter from "./modules/orders/route.js";
import paymentsRouter from "./modules/payments/route.js";
import reviewsRouter from "./modules/reviews/route.js";
import sellerApplicationsRouter from "./modules/sellerApplications/route.js";
import notificationsRouter from "./modules/notifications/route.js";
import wishlistRouter from "./modules/wishlist/route.js";
import dashboardRouter from "./modules/dashboard/route.js";
import assistantRouter from "./modules/assistant/route.js";
import { handleStripeWebhook } from "./modules/payments/controller.js";

const app = express();
app.set("trust proxy", 1);

const corsOptions = {
  origin(origin, callback) {
    if (!origin || origin === env.clientUrl) {
      return callback(null, true);
    }
    return callback(new Error("CORS origin denied"));
  },
  allowedHeaders: ["Authorization", "Content-Type"],
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
};

app.use(cors(corsOptions));
app.post("/api/payments/webhook", express.raw({ type: "application/json", limit: "1mb" }), handleStripeWebhook);
app.use(express.json({ limit: "4mb" }));

app.use(healthRouter);
app.use("/api/users", usersRouter);
app.use("/api/uploads", uploadsRouter);
app.use("/api/categories", categoriesRouter);
app.use("/api/listings", listingsRouter);
app.use("/api/orders", ordersRouter);
app.use("/api/payments", paymentsRouter);
app.use("/api/reviews", reviewsRouter);
app.use("/api/seller-applications", sellerApplicationsRouter);
app.use("/api/notifications", notificationsRouter);
app.use("/api/wishlist", wishlistRouter);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/assistant", assistantRouter);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
