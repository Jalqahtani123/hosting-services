import "server-only";
import { prisma } from "./prisma";
import { sendMail } from "./mail";
import { linkBase } from "./request-origin";

export type NoticeLevel = "info" | "warning" | "danger" | "success";

/** In-app notice (dashboard bell + banners) plus an email copy when SMTP is configured. */
export async function notifyUser(
  userId: string,
  notice: { title: string; body: string; level?: NoticeLevel; link?: string; serverId?: string; email?: boolean },
) {
  const n = await prisma.notification.create({
    data: { userId, title: notice.title, body: notice.body, level: notice.level ?? "info", link: notice.link ?? null, serverId: notice.serverId ?? null },
  });
  if (notice.email !== false) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
    if (user) {
      const link = notice.link ? `\n\nOpen: ${await linkBase()}${notice.link}` : "";
      await sendMail(user.email, notice.title, `Hi ${user.name ?? ""},\n\n${notice.body}${link}`).catch((err) => console.error("[notify] email failed", err));
    }
  }
  return n;
}
