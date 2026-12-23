import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { myReminderSchedule } from "@/server/services/prescriptions";

/** Alarms for THIS phone: only reminders whose device is the signed-in user. */
export const GET = route(async ({ user }) => myReminderSchedule(user!));
