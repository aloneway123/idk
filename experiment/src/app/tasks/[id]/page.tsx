import { notFound } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { taskDetail } from "@/lib/tasks";
import { TaskView } from "@/components/task-view";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const detail = await taskDetail(id, null);
  return { title: detail ? detail.task.title : "Task not found" };
}

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  const detail = await taskDetail(id, user);
  if (!detail) notFound();
  const db = await getDb();
  await db.query(`update tasks set views = views + 1 where id = $1`, [id]);
  return <TaskView detail={detail} viewerId={user?.id ?? null} />;
}