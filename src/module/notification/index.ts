export { notificationRouter } from "./notification.controller";
export {
  listNotificationsSchema,
  notificationIdParamSchema,
  registerDeviceTokenSchema,
  sendTestNotificationSchema,
  unregisterDeviceTokenSchema,
} from "./notification.validation";
export { notificationService } from "../../common/service/notification.service";
