import { Router } from "express";
import type { Request, Response, Router as RouterType } from "express";
import { UnauthorizedException } from "../../common/exceptions/appException";
import { authenticationMiddleware } from "../../common/middleware/authentication.middleware";
import { responseFormatterMiddeware } from "../../common/middleware/response.formatter.middeware";
import {
  getValidated,
  validationMiddleware,
} from "../../common/middleware/validation.middleware";
import { notificationService } from "../../common/service/notification.service";
import { makeTranslator, type Translator } from "../../common/utils";
import {
  listNotificationsSchema,
  notificationIdParamSchema,
  registerDeviceTokenSchema,
  sendTestNotificationSchema,
  unregisterDeviceTokenSchema,
} from "./notification.validation";

export const notificationRouter: RouterType = Router();

const translator = (res: Response): Translator =>
  makeTranslator(
    typeof res.locals.language === "string" ? res.locals.language : "en",
  );

const currentUserId = (req: Request): string => {
  const userId = req.user?.id;

  if (!userId) {
    throw new UnauthorizedException("errors:unauthorized");
  }

  return userId;
};

notificationRouter.use(authenticationMiddleware);

notificationRouter.post(
  "/token",
  validationMiddleware(registerDeviceTokenSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { body } = getValidated<typeof registerDeviceTokenSchema>(req);

    const result = await notificationService.registerDeviceToken({
      userId: currentUserId(req),
      fcmToken: body.fcmToken,
      platform: body.platform,
      userAgent: req.headers["user-agent"],
    });

    return {
      status: 200,
      message: translator(res)("notification:token_registered"),
      data: result,
    };
  }),
);

notificationRouter.delete(
  "/token",
  validationMiddleware(unregisterDeviceTokenSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { body } = getValidated<typeof unregisterDeviceTokenSchema>(req);

    const result = await notificationService.unregisterDeviceToken({
      userId: currentUserId(req),
      fcmToken: body.fcmToken,
      allDevices: body.allDevices,
    });

    return {
      status: 200,
      message: translator(res)("notification:token_removed"),
      data: result,
    };
  }),
);

notificationRouter.post(
  "/test",
  validationMiddleware(sendTestNotificationSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { body } = getValidated<typeof sendTestNotificationSchema>(req);

    const result = await notificationService.sendTestNotification({
      userId: currentUserId(req),
      fcmToken: body.fcmToken,
      title: body.title,
      body: body.body,
    });

    return {
      status: 200,
      message: translator(res)("notification:test_sent"),
      data: result,
    };
  }),
);

notificationRouter.get(
  "/unread-count",
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const unreadCount = await notificationService.getUnreadCount(
      currentUserId(req),
    );

    return {
      status: 200,
      message: translator(res)("notification:unread_count_fetched"),
      data: { unreadCount },
    };
  }),
);

notificationRouter.get(
  "/",
  validationMiddleware(listNotificationsSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { query } = getValidated<typeof listNotificationsSchema>(req);

    const result = await notificationService.listUserNotifications({
      userId: currentUserId(req),
      page: query.page,
      limit: query.limit,
      unreadOnly: query.unreadOnly,
    });

    return {
      status: 200,
      message: translator(res)("notification:list_fetched"),
      data: result,
    };
  }),
);

notificationRouter.patch(
  "/read-all",
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const result = await notificationService.markAllNotificationsRead(
      currentUserId(req),
    );

    return {
      status: 200,
      message: translator(res)("notification:marked_all_read"),
      data: result,
    };
  }),
);

notificationRouter.patch(
  "/:notificationId/read",
  validationMiddleware(notificationIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof notificationIdParamSchema>(req);

    const notification = await notificationService.markNotificationRead({
      userId: currentUserId(req),
      notificationId: params.notificationId,
    });

    return {
      status: 200,
      message: translator(res)("notification:marked_read"),
      data: { notification },
    };
  }),
);

notificationRouter.delete(
  "/:notificationId",
  validationMiddleware(notificationIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof notificationIdParamSchema>(req);

    const result = await notificationService.deleteNotification({
      userId: currentUserId(req),
      notificationId: params.notificationId,
    });

    return {
      status: 200,
      message: translator(res)("notification:deleted"),
      data: result,
    };
  }),
);

notificationRouter.delete(
  "/",
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const result = await notificationService.clearAllNotifications(
      currentUserId(req),
    );

    return {
      status: 200,
      message: translator(res)("notification:cleared"),
      data: result,
    };
  }),
);
