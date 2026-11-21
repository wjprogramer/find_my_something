import { TaskForm } from './task-form';

export default function NewTaskPage() {
  return (
    <div>
      <h1 className="text-xl font-semibold">新增遺失任務</h1>
      <p className="mt-1 mb-6 text-sm text-stone-500">
        建立後會定期比對拾得物公告；任務結束（找到、放棄或到期）就停止爬取與判斷。
      </p>
      <TaskForm />
    </div>
  );
}
