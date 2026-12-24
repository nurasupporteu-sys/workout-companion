// Язык интерфейса. Приложение написано по-русски; для английского текст на экране переводится
// по словарю на лету (MutationObserver): фразы целиком, затем единицы рядом с числами.
// Чат с тренером и поля ввода не трогаем — там текст пользователя и ответы Gemini.
// Язык читается прямо из localStorage (без импорта store.js), смена — с перезагрузкой.

export const LANG = (() => {
  try { return JSON.parse(localStorage.getItem('workout-companion-v1'))?.settings?.lang || 'ru'; } catch { return 'ru'; }
})();
export const isEn = LANG === 'en';

const D = {
  // ---------- Штуки, порции и своя база ----------
  'Граммы': 'Grams', 'Штуки': 'Pieces', 'Порции': 'Servings', 'Штука': 'Piece', 'Порция': 'Serving', 'Штук': 'Pieces', 'Порций': 'Servings',
  'штука': 'piece', 'порция': 'serving', 'порции': 'servings', 'порций': 'servings', 'порц.': 'srv.', 'порц. весят': 'servings weigh', 'шт весят': 'pcs weigh',
  'Сколько съели, шт': 'How many, pc', 'Сколько съели порций': 'How many servings', 'Введите количество': 'Enter the amount',
  'Размер порции': 'Serving size', 'Убрать размер': 'Remove size', 'Размер сохранён': 'Size saved', 'Размер убран': 'Size removed', 'Укажите вес': 'Enter the weight',
  'Штука или порция (необязательно)': 'Piece or serving (optional)', 'Сколько они весят, г': 'How much they weigh, g',
  'Можно сразу всю упаковку: 10 и 500 г': 'You can enter the whole pack: 10 and 500 g', 'Укажите и количество, и вес': 'Enter both the amount and the weight',
  'Сколько получилось (необязательно)': 'How many it made (optional)', 'Сколько получилось': 'How many it made', 'Единица: граммы, штуки или порции': 'Unit: grams, pieces or servings',
  'В базу:': 'Saving:',
  'В базу': 'Save to my foods', 'Уже в базе': 'Already in my foods', 'Добавлено (≈), в базу:': 'Added (≈), saved to my foods:', 'Количество': 'Amount', 'Граммы или штуки': 'Grams or pieces',
  'Поправьте количество, если знаете точнее — КБЖУ пересчитается.': 'Adjust the amount if you know better — macros will recalculate.',
  'Отметьте хотя бы одно блюдо и укажите количество': 'Mark at least one dish and enter the amount',
  'Сюда попадают продукты с фото этикеток, по штрих-коду, из оценок Gemini и добавленные вручную.': 'Foods from label photos, barcodes, Gemini estimates and manual entry land here.',
  // ---------- Сбои, отмена, восстановление ----------
  'Остановить': 'Stop',
  'Ответ оборвался': 'The answer was cut off', 'Ответ остановлен': 'Answer stopped',
  'Ответ оборвался — нажмите «Повторить»': 'The answer was cut off — tap “Retry”',
  'Тренер не ответил': 'The coach did not reply',
  'Тренер не ответил в чате «': 'The coach did not reply in chat “',
  'Отменить нельзя: вы уже изменили эти же записи': 'Cannot undo: you have already changed these entries',
  'В одном сообщении — не больше 6 вложений': 'No more than 6 attachments per message',
  'Сначала отправьте или очистите то, что в поле ввода': 'First send or clear what is in the input field',
  'С вложениями — нажмите «Повторить»': 'With attachments — tap “Retry”',
  'Закрыть без сохранения? Изменения пропадут.': 'Close without saving? Your changes will be lost.',
  'Не сохранять': 'Discard',
  'нет доступа': 'no access',
  'Нет ответа': 'No answer',
  'Open Food Facts сейчас не отвечает.': 'Open Food Facts is not responding right now.',
  'Попробовать ещё раз': 'Try again',
  'Отметьте хотя бы одно блюдо и укажите граммы': 'Mark at least one dish and enter grams',
  'Проверьте возраст: от': 'Check your age: from',
  'Проверьте рост: от': 'Check your height: from',
  'Проверьте вес: от': 'Check your weight: from',
  'Проверьте калории: от': 'Check calories: from',
  'до': 'to',
  'Проверьте белки, жиры и углеводы': 'Check protein, fat and carbs',
  'Подход удалён': 'Set removed',
  'Числа введены, но не отмечены галочкой:': 'Numbers entered but not ticked:',
  'Засчитать?': 'Count them?',
  'Засчитать': 'Count them',
  'Завершить без них': 'Finish without them',
  'После последнего подхода прошло больше часа. Когда закончилась тренировка?': 'More than an hour has passed since the last set. When did the workout end?',
  'Сразу после него —': 'Right after it —',
  'Сейчас —': 'Now —',
  'Файл копии повреждён — данные на телефоне не изменены': 'The backup file is damaged — data on the phone is unchanged',
  'Файл повреждён или это не резервная копия': 'The file is damaged or is not a backup',
  'Не хватило памяти телефона — данные не изменены': 'Not enough storage — data is unchanged',
  'Вернуть данные до восстановления': 'Bring back the data from before the restore',
  'Вернуть': 'Bring back',
  'Вернуть данные, которые были до восстановления из файла? Текущие заменятся.': 'Bring back the data from before the restore? Current data will be replaced.',
  'Не удалось сохранить запасную копию текущих данных. Всё равно заменить?': 'Could not save a safety copy of the current data. Replace anyway?',
  'Данные восстановлены. Пропущено повреждённых записей:': 'Data restored. Damaged entries skipped:',
  'Доступна новая версия': 'A new version is available',
  'Обновить': 'Update',
  'Память приложения заполнена, новые данные не сохраняются. Сохраните резервную копию («Ещё» → «Резервная копия») и удалите старые чаты.': 'App storage is full and new data is not being saved. Save a backup (“More” → “Backup”) and delete old chats.',
  // ---------- Навигация, общее ----------
  'Питание': 'Nutrition', 'Силовые': 'Strength', 'Бег': 'Running', 'Тренер': 'Coach', 'Ещё': 'More',
  'Сегодня': 'Today', 'Вчера': 'Yesterday', 'Завтра': 'Tomorrow', 'сегодня': 'today',
  'января': 'Jan', 'февраля': 'Feb', 'марта': 'Mar', 'апреля': 'Apr', 'мая': 'May', 'июня': 'Jun',
  'июля': 'Jul', 'августа': 'Aug', 'сентября': 'Sep', 'октября': 'Oct', 'ноября': 'Nov', 'декабря': 'Dec',
  'Январь': 'January', 'Февраль': 'February', 'Март': 'March', 'Апрель': 'April', 'Май': 'May', 'Июнь': 'June',
  'Июль': 'July', 'Август': 'August', 'Сентябрь': 'September', 'Октябрь': 'October', 'Ноябрь': 'November', 'Декабрь': 'December',
  'вс': 'Sun', 'пн': 'Mon', 'вт': 'Tue', 'ср': 'Wed', 'чт': 'Thu', 'пт': 'Fri', 'сб': 'Sat',
  'Вс': 'Su', 'Пн': 'Mo', 'Вт': 'Tu', 'Ср': 'We', 'Чт': 'Th', 'Пт': 'Fr', 'Сб': 'Sa',
  'Удалить': 'Delete', 'Отмена': 'Cancel', 'Сохранить': 'Save', 'Готово': 'Done', 'Готово.': 'Done.',
  'Изменить': 'Edit', 'Открыть': 'Open', 'Убрать': 'Remove', 'Отменить': 'Undo', 'Заменить': 'Replace',
  'Найти': 'Find', 'Начать': 'Start', 'Записать': 'Log', 'Очистить': 'Clear', 'Отлично': 'Great', 'Закончить': 'Finish',
  'Не удалось прочитать фото': 'Could not read the photo', 'Сохранено': 'Saved',
  'План недели': 'Weekly plan',
  'Нажмите на день, чтобы назначить тренировку': 'Tap a day to assign a workout',
  'На сегодня всё': 'All done for today',
  'Сегодня отдых': 'Rest day',
  'Повторяется каждую неделю': 'Repeats every week',
  'ещё:': 'also:',
  'Выполнено:': 'Completed:',
  'Сначала создайте шаблон тренировки': 'Create a workout template first',
  'Понедельник': 'Monday',
  'Вторник': 'Tuesday',
  'Среда': 'Wednesday',
  'Четверг': 'Thursday',
  'Пятница': 'Friday',
  'Суббота': 'Saturday',
  'Воскресенье': 'Sunday',
  'Изменение сообщения': 'Editing message',
  'Сначала закончите изменение сообщения': 'Finish editing the message first',
  'Сначала остановите ответ': 'Stop the answer first',
  'Сначала отправьте или уберите вложения': 'Send or remove the attachments first',
  'Введите текст сообщения': 'Enter the message text',
  'Сообщения после этого удалятся, тренер ответит заново.': 'Messages after this one will be deleted and the coach will answer again.',
  'То, что он уже записал в приложение, останется.': 'What it already logged in the app will stay.',
  'Дни недели': 'Days of the week', 'Каждый день': 'Every day', 'без дней недели': 'no weekdays',
  'Меню': 'Menu', 'Поиск': 'Search', 'Название': 'Name', 'Необязательно': 'Optional', 'Дата': 'Date', 'Заметка': 'Note',
  'ккал': 'kcal', 'Ккал': 'Kcal', 'кг': 'kg', 'км': 'km', 'мин/км': 'min/km', 'км/ч': 'km/h', 'МБ': 'MB', 'КБ': 'KB', 'повт': 'reps',
  'г/кг': 'g/kg', 'упр.': 'ex.', 'см': 'cm', 'лет': 'y.o.',

  // ---------- Питание ----------
  'Завтрак': 'Breakfast', 'Обед': 'Lunch', 'Ужин': 'Dinner', 'Перекус': 'Snack', 'Без названия': 'Untitled',
  'Предыдущий день': 'Previous day', 'Выбрать день в календаре': 'Pick a day in the calendar', 'Следующий день': 'Next day',
  'осталось': 'left', 'сверх нормы': 'over target', 'из': 'of',
  'Белки': 'Protein', 'Жиры': 'Fat', 'Углеводы': 'Carbs', 'Углев.': 'Carbs',
  'Как вчера': 'Same as yesterday', 'Отметить всё': 'Mark all', 'Добавить в «': 'Add to «', 'Добавить в': 'Add to', 'Неделя': 'Week', 'Средне за дни с записями:': 'Average over logged days:',
  'ккал · цель': 'kcal · target', 'Приём пищи': 'Meal', 'Удалить запись': 'Delete entry', 'Введите граммы': 'Enter grams',
  'На 100 г:': 'Per 100 g:', 'Сколько съели, г': 'Amount eaten, g', 'Добавлено': 'Added', 'Добавлено (≈)': 'Added (≈)',
  'Поиск продукта': 'Search food', 'Фото этикетки': 'Label photo', 'Штрих-код': 'Barcode', 'Свой продукт': 'Custom food',
  'Описать': 'Describe', 'рецепт': 'recipe', 'моё': 'mine', 'было': 'was', 'Недавние': 'Recent', 'Мои продукты': 'My foods',
  'Начните вводить название. В базе есть основные продукты; чего нет — сфоткайте этикетку.': 'Start typing a name. The base has common foods; for anything else, snap the label.',
  'В базе не нашлось.': 'Not found in the base.', 'Искать «': 'Search «', 'в Open Food Facts': 'in Open Food Facts',
  'Добавлено:': 'Added:', '«+» — отметить, затем добавить всё разом': '“+” — mark, then add all at once', 'Отметить': 'Mark', 'Убрать отметку': 'Unmark', 'Отметки сброшены': 'Selection discarded', 'Добавить': 'Add', 'Добавлено в': 'Added to',
  'Добавить:': 'Add:', 'Напр. Protein jogurt Pilos': 'E.g. Protein jogurt Pilos', 'Значения на 100 г': 'Values per 100 g',
  'Сохранить продукт': 'Save food', 'Проверьте цифры: по БЖУ выходит ≈': 'Check the numbers: macros give ≈',
  'ккал, а указано': 'kcal, but you entered', 'Введите название': 'Enter a name', 'Введите КБЖУ': 'Enter kcal and macros',
  'Продукт сохранён в базу': 'Food saved to your base', 'Таблица КБЖУ целиком в рамке, без бликов': 'Fit the whole nutrition table in the frame, no glare',
  'Галерея': 'Gallery', 'Сделать снимок': 'Take photo', 'Фонарик': 'Flashlight', 'Камера недоступна:': 'Camera unavailable:',
  'Выберите фото из галереи.': 'Pick a photo from the gallery.',
  'Сначала добавьте ключ Gemini в «Ещё» → «Настройки»': 'First add a Gemini key in «More» → «Settings»',
  'Добавьте ключ Gemini в «Ещё» → «Настройки»': 'Add a Gemini key in «More» → «Settings»',
  'Читаю этикетку…': 'Reading the label…', 'Проверьте цифры': 'Check the numbers',
  'Распознано с фото. Сверьте с упаковкой и поправьте, если нужно.': 'Read from the photo. Compare with the package and fix if needed.',
  'Не удалось загрузить сканер': 'Could not load the scanner', 'Наведите камеру на штрих-код': 'Point the camera at the barcode',
  'или введите цифры': 'or type the digits', 'Введите цифры вручную.': 'Type the digits manually.', 'Ищу продукт…': 'Looking up the product…',
  'Найдено в Open Food Facts': 'Found in Open Food Facts', 'Данные вносят пользователи — сверьте с упаковкой.': 'Data is user-contributed — check against the package.',
  'Данные вносят пользователи — сверяйте с упаковкой.': 'Data is user-contributed — check against the package.',
  'Нет связи с Open Food Facts.': 'No connection to Open Food Facts.', 'Этого штрих-кода нет в базах.': 'This barcode is not in the databases.',
  'Не найдено': 'Not found',
  'Сфоткайте таблицу КБЖУ — продукт сохранится вместе со штрих-кодом, и в следующий раз найдётся сразу.': 'Snap the nutrition table — the food will be saved with the barcode and found instantly next time.',
  'Сфоткать этикетку': 'Snap the label', 'Ввести вручную': 'Enter manually', 'Ищу в Open Food Facts…': 'Searching Open Food Facts…',
  'Ничего не нашлось. Попробуйте фото этикетки.': 'Nothing found. Try a label photo.',
  'Описать, что съели': 'Describe what you ate',
  'оценит КБЖУ приблизительно. Пример: «борщ тарелка, 2 куска хлеба, сметана ложка».': 'will roughly estimate calories and macros. Example: «bowl of borscht, 2 slices of bread, a spoon of sour cream».',
  'Что и сколько съели': 'What and how much you ate', 'Оценить': 'Estimate', 'считает…': 'is calculating…',
  'Не удалось ничего распознать': 'Could not recognize anything', 'Оценка Gemini': 'Gemini estimate',
  'Это приблизительно. Поправьте граммы, если знаете точнее — КБЖУ пересчитается.': 'This is approximate. Fix the grams if you know better — macros will update.',
  'Добавить в дневник': 'Add to diary', 'Итого': 'Total',
  'Фото еды': 'Meal photo', 'Вся тарелка в кадре, лучше сверху и при хорошем свете': 'Keep the whole plate in frame, ideally from above in good light',
  'Предыдущий месяц': 'Previous month', 'Следующий месяц': 'Next month',
  'в норме': 'on target', 'меньше нормы': 'under target', 'больше нормы': 'over target',

  // ---------- Тренер: чаты ----------
  'Все чаты': 'All chats', 'Чаты': 'Chats', 'Новый чат': 'New chat', 'Меню чата': 'Chat menu', 'Чат': 'Chat',
  'Удалить чат': 'Delete chat', 'Переименовать чат': 'Rename chat', 'Чат переименован': 'Chat renamed', 'Пустой чат': 'Empty chat', 'Чатов пока нет.': 'No chats yet.', 'Вы:': 'You:', 'Тренер · Gemini': 'Coach · Gemini',
  'отвечает в другом чате…': 'replying in another chat…', 'Это уже новый чат': 'This is already a new chat',
  'Тренер ещё отвечает': 'The coach is still replying', 'Тренер отвечает в другом чате — подождите': 'The coach is replying in another chat — please wait',
  'Подождите, тренер ещё отвечает в этом чате': 'Wait, the coach is still replying in this chat', 'Подождите, тренер ещё отвечает': 'Wait, the coach is still replying',
  'Тренер ответил в чате': 'The coach replied in chat', 'Сообщения и прикреплённые файлы удалятся.': 'Messages and attached files will be deleted.', 'Удалить чат «': 'Delete chat “',
  // ---------- Силовые ----------
  'Прогресс': 'Progress', 'Все': 'All', 'Другие': 'Other', 'Эта неделя': 'This week', 'Прошлая неделя': 'Last week',
  'тренировка': 'workout', 'тренировки': 'workouts', 'тренировок': 'workouts', 'подход': 'set', 'подхода': 'sets', 'подходов': 'sets',
  'рекорд': 'record', 'рекорда': 'records', 'рекордов': 'records', 'Подробнее': 'Details', 'Показать ещё': 'Show more',
  'Нет тренировок с этим фильтром.': 'No workouts for this filter.', 'Прогресс появится после первой завершённой тренировки.': 'Progress will appear after your first finished workout.',
  'тренировок за 30 дней': 'workouts in 30 days', 'тоннаж за 30 дней': 'volume in 30 days', 'за 30 дней': 'in 30 days',
  'Новые рекорды': 'New records', 'Упражнения': 'Exercises', 'Найти упражнение': 'Find exercise',
  'Линия — расчётный максимум на 1 повтор по каждой тренировке. Нажмите, чтобы открыть график.': 'Line — estimated one-rep max per workout. Tap to open the chart.',
  'рекорд веса': 'weight record', 'лучший 1ПМ': 'best 1RM', '1ПМ': '1RM', 'Макс. вес': 'Max weight', 'Тоннаж': 'Volume',
  'Расчётный максимум на 1 повтор (формула Эпли: вес × (1 + повторы/30)) — позволяет сравнивать подходы с разным числом повторов.': 'Estimated one-rep max (Epley: weight × (1 + reps/30)) — lets you compare sets with different reps.',
  'Самый тяжёлый вес за тренировку.': 'Heaviest weight in the workout.', 'Тоннаж — сумма вес × повторы во всех подходах.': 'Volume — sum of weight × reps across all sets.',
  'Последние тренировки': 'Recent workouts', 'Все повторы взяты — попробуйте': 'All reps hit — try', 'Цель — добрать до': 'Goal — reach',
  'повт. с': 'reps with', '🏆 Новый рекорд:': '🏆 New record:',
  '(удалённое упражнение)': '(deleted exercise)', 'Другое': 'Other', 'Упражнение': 'Exercise', '+ Своё упражнение': '+ Custom exercise',
  'Своё упражнение': 'Custom exercise', 'Не найдено — добавьте своё.': 'Not found — add your own.', 'Новое упражнение': 'New exercise',
  'Группа мышц': 'Muscle group', 'Программа': 'Program', 'упр. ·': 'ex. ·',
  'Шаблонов пока нет. Создайте день программы — упражнения, подходы, повторы и отдых.': 'No templates yet. Create a program day — exercises, sets, reps and rest.',
  'Загрузить мою программу': 'Load my program', 'Шаблон': 'Template', '+ Шаблон': '+ Template', 'Пустая тренировка': 'Empty workout',
  'История': 'History', 'Здесь появятся завершённые тренировки.': 'Finished workouts will appear here.',
  'Прогресс по упражнению': 'Exercise progress', 'Выбрать упражнение': 'Choose exercise', 'Программа загружена: 4 дня': 'Program loaded: 4 days',
  'Гигасет': 'Gigaset', 'Ультрасет': 'Ultraset', 'Мегасет': 'Megaset', 'Суперсет': 'Superset',
  'гигасет': 'gigaset', 'ультрасет': 'ultraset', 'мегасет': 'megaset', 'суперсет': 'superset',
  'с предыдущим:': 'with previous:', 'В суперсете': 'In superset', 'Отдых между упражнениями': 'Rest between exercises', 'после каждого упражнения': 'after each exercise', 'Как в шаблоне': 'Same as template', 'Сохранить в шаблон': 'Save to template', 'Отдых между упражнениями, с': 'Rest between exercises, s', 'Меню тренировки': 'Workout menu', 'Отдых между подходами суперсета, с': 'Rest between superset sets, s', 'Отдых круга, с': 'Round rest, s', 'отдых после круга': 'rest after round', 'В суперсете одна галочка засчитывает подход во всех упражнениях, отдых общий — после каждого круга.': 'In a superset one tick logs the set for every exercise; rest is shared, after each round.',  'Галочка засчитывает подход сразу во всех упражнениях': 'One tick logs the set for every exercise in the', 'суперсета': 'superset', 'мегасета': 'mega set', 'ультрасета': 'ultra set', 'гигасета': 'giga set', 'Новый шаблон': 'New template', 'Напр. День 1 — Верх': 'E.g. Day 1 — Upper',
  'Заметка к дню (разминка, акценты)': 'Day note (warm-up, focus)', 'Убрать из суперсета': 'Remove from superset',
  'Суперсет с предыдущим': 'Superset with previous', 'Подходы': 'Sets', 'Повторы': 'Reps', 'Отдых, с': 'Rest, s',
  'Заметка (вес, темп, техника)': 'Note (weight, tempo, form)', 'Удалить шаблон': 'Delete template',
  'Порядок: зажмите упражнение и перетащите. Если вынести упражнение из суперсета, оно из него выйдет.': 'Order: press and hold an exercise, then drag. Moving it out of a superset removes it from the superset.',
  'В суперсете отдых указывается после каждого упражнения (0 — сразу к следующему). Между упражнениями —': 'In a superset, rest is set after each exercise (0 — go straight to the next). Between exercises —',
  'с (меняется в настройках).': 's (change it in Settings).', 'Удалить шаблон «': 'Delete template «', 'История тренировок останется.': 'Workout history will stay.',
  'Тренировка': 'Workout', 'без отдыха': 'no rest', 'Дальше:': 'Next:', 'Сразу:': 'Straight to:', 'Следующее:': 'Next up:',
  'Последнее упражнение сделано — можно завершать': 'Last exercise done — you can finish', 'Без отдыха — следующий подход': 'No rest — next set',
  'Отдых': 'Rest', 'отдых': 'rest', 'План:': 'Plan:', 'Прошлый раз': 'Last time', 'отказ': 'failure', 'Отказ': 'Failure',
  'Подход сделан': 'Set done', '+ подход': '+ set', '− подход': '− set',
  'Завершить тренировку': 'Finish workout', 'Отменить тренировку': 'Cancel workout', 'Введите повторения': 'Enter reps',
  'Отменить тренировку? Записанные подходы не сохранятся.': 'Cancel the workout? Logged sets will not be saved.',
  'Отдых между подходами, с': 'Rest between sets, s', 'Заменить упражнение': 'Replace exercise', 'Удалить из тренировки': 'Remove from workout',
  'Ни один подход не отмечен. Закончить без сохранения?': 'No sets are checked. Finish without saving?',
  'подходов:': 'sets:', 'т тоннаж': 't volume', 'первый раз — не рекорд': 'first time — not a record',
  'Обновить шаблон «': 'Update template «', 'Шаблон обновлён': 'Template updated',
  'Изменить тренировку': 'Edit workout', 'Длительность, мин': 'Duration, min', 'Добавьте хотя бы один подход': 'Add at least one set',
  'макс. вес': 'max weight', 'расчётный 1ПМ': 'estimated 1RM', 'до отказа': 'to failure', 'Удалить тренировку': 'Delete workout',
  'Удалить эту тренировку из истории?': 'Delete this workout from history?', 'Пока нет данных по этому упражнению.': 'No data for this exercise yet.',
  'Линия — расчётный 1ПМ (по формуле Эпли: вес × (1 + повторы/30)).': 'Line — estimated 1RM (Epley formula: weight × (1 + reps/30)).',
  'Рекорд веса:': 'Weight record:', 'лучший 1ПМ:': 'best 1RM:', 'отказ)': 'failure)',
  'Пропустить': 'Skip', 'Пора!': 'Time!',

  // ---------- Бег ----------
  'км/ч с': 'km/h since', 'Кросс': 'Easy run', 'Спринты': 'Sprints', 'Полуспринты': 'Tempo intervals', 'Записать тренировку': 'Log workout',
  'Скорость на дорожке': 'Treadmill speed', 'Отрезков': 'Intervals', 'Выполнено': 'Completed', 'Отрезок, м': 'Interval, m',
  'Отдых, мин': 'Rest, min', 'Наклон, %': 'Incline, %', 'Как далось': 'How it felt', 'Легко': 'Easy', 'Нормально': 'OK', 'На пределе': 'All-out',
  'легко': 'easy', 'нормально': 'ok', 'на пределе': 'all-out',
  'Дорожка': 'Treadmill', 'Улица': 'Outdoors', 'дорожка': 'treadmill', 'улица': 'outdoors', 'Скорость, км/ч': 'Speed, km/h',
  'самочувствие…': 'how you felt…', 'Меньше': 'Less', 'Больше': 'More', 'отрезок': 'interval', 'всего': 'total', 'Темп': 'Pace',
  'Укажите скорость, число отрезков и длину отрезка': 'Enter speed, number of intervals and interval length',
  'Заполните время и': 'Enter time and', 'скорость': 'speed', 'Тренировка сохранена': 'Workout saved', '🏆 Рекорд скорости:': '🏆 Speed record:',
  'Нажмите': 'Tap', 'чтобы записать первую тренировку.': 'to log your first workout.',
  'на этой скорости': 'at this speed', 'Пора прибавить: попробуйте': 'Time to speed up: try',
  'сейчас': 'now', 'рекорд (все отрезки)': 'record (all intervals)',
  'Скорость на каждой тренировке.': 'Speed in each workout.', 'Пустая точка — выполнены не все отрезки.': 'Hollow dot — not all intervals completed.',
  'Здесь появятся пробежки.': 'Your runs will appear here.', 'Скорость': 'Speed', 'Отрезки': 'Intervals',
  'каждый': 'each', 'Время': 'Time', 'Где': 'Where', 'Дистанция': 'Distance', 'Наклон': 'Incline',
  'Удалить эту тренировку?': 'Delete this workout?', 'мин': 'min',
  'Время + темп': 'Time + pace', 'Время + дистанция': 'Time + distance', 'Время (мин или мм:сс)': 'Time (min or mm:ss)',
  'Напр. 25 или 20:30': 'E.g. 25 or 20:30', 'или 20:30': 'or 20:30', 'Темп, мин/км': 'Pace, min/km', 'Дистанция, км': 'Distance, km',
  'Заметка (интервалы, самочувствие)': 'Note (intervals, how you felt)', 'Сохранить пробежку': 'Save run', 'За 7 дней': 'Last 7 days',
  'км ·': 'km ·', 'пробеж. · средний темп': 'runs · avg pace', 'Пробежек пока нет.': 'No runs yet.', 'Дистанция:': 'Distance:', 'Темп:': 'Pace:',
  'темп': 'pace', 'дистанцию': 'distance', 'Проверьте цифры: темп выходит': 'Check the numbers: pace comes out',
  'Пробежка сохранена': 'Run saved', 'км за': 'km in', 'Удалить пробежку?': 'Delete this run?',
  'Темп последних пробежек (выше — быстрее)': 'Pace of recent runs (higher — faster)', 'Пробежка': 'Run',

  // ---------- Тренер ----------
  'Очистить чат': 'Clear chat', 'печатает…': 'typing…', 'Gemini · на связи': 'Gemini · online', 'Чтобы задавать вопросы, добавьте бесплатный ключ Gemini API:': 'To ask questions, add a free Gemini API key:',
  'Ещё → Настройки': 'More → Settings', 'Там же инструкция, где его взять.': 'There is a guide on how to get one.',
  'Спросите про технику, программу или питание. Например:': 'Ask about form, your program or nutrition. For example:',
  'Как правильно делать румынскую тягу?': 'How do I do a Romanian deadlift properly?', 'Чем добрать 150 г белка за день?': 'How do I hit 150 g of protein a day?',
  'Почему не растёт жим лёжа?': 'Why is my bench press stuck?', 'Прикрепить фото, видео или PDF': 'Attach a photo, video or PDF',
  'Вопрос тренеру…': 'Ask your coach…', 'Голосовой ввод': 'Voice input', 'Остановить запись': 'Stop recording', 'Говорите…': 'Speak…', 'Распознаю…': 'Transcribing…', 'Не расслышал — попробуйте ещё раз': 'Didn’t catch that — try again', 'Нет доступа к микрофону — разрешите его в настройках iPhone для этого приложения': 'No microphone access — allow it in iPhone settings for this app', 'Голосовой ввод не поддерживается на этом устройстве': 'Voice input isn’t supported on this device', 'Не удалось распознать речь': 'Couldn’t recognise speech', 'Отправить': 'Send', 'Отменить все изменения из этого ответа?': 'Undo all changes from this reply?',
  'Отменить изменения': 'Undo changes', 'Изменения отменены': 'Changes undone', 'Отменить нельзя: после этого данные менялись вручную': 'Cannot undo: the data was changed manually afterwards',
  'Скопировать': 'Copy', 'Повторить': 'Retry', 'Скопировано': 'Copied', 'Сначала отмените изменения этого ответа': 'Undo this reply’s changes first',
  'Очистить историю чата? Прикреплённые файлы тоже удалятся.': 'Clear chat history? Attached files will be deleted too.',
  'Не удалось открыть хранилище:': 'Could not open storage:', 'Файл пропал из памяти приложения — пришлите его заново': 'The file is gone from app storage — send it again',
  'Оригинал удалён при очистке памяти — осталось только превью': 'The original was removed when you cleared storage — only the preview is left',
  'Это вложение отправлено до обновления — сам файл тогда не сохранялся': 'This attachment was sent before an update — the file itself was not saved then',
  'целиком': 'whole', 'Вложение': 'Attachment', 'Сделал, что успел. Проверьте результат.': 'Did what I could. Please check the result.',
  'Подождите, файл ещё обрабатывается': 'Wait, the file is still processing', 'Вложения слишком большие для одного сообщения — отправьте по одному': 'Attachments are too big for one message — send them one at a time',
  'Файл не сохранился на телефоне:': 'File was not saved on the phone:', 'нет места': 'no space',
  'Не удалось прочитать файл': 'Could not read the file', 'видео': 'video', 'Не удалось обработать видео. Попробуйте обрезать его до 10–20 секунд.': 'Could not process the video. Try trimming it to 10–20 seconds.',
  'с (кадры)': 's (frames)', 'слишком большой (больше 12 МБ)': 'is too big (over 12 MB)', 'Этот тип файла не поддерживается: можно фото, видео или PDF': 'This file type is not supported: photo, video or PDF only',
  'Не хватило места для файла': 'Not enough space for the file',
  // действия тренера
  'г —': 'g —', 'нет записи': 'no entry', 'Удалено:': 'Deleted:', 'Продукт в базе:': 'Food in base:', 'ккал/100 г)': 'kcal/100 g)',
  'неправдоподобный вес': 'implausible weight', 'Вес': 'Weight', 'нужно время и скорость, темп или дистанция': 'needs time and speed, pace or distance', 'для интервалов нужны скорость (или темп) и число отрезков': 'intervals need speed (or pace) and number of reps',
  'Шаблон «': 'Template «', 'обновлён)': 'updated)', 'Новые упражнения:': 'New exercises:', 'Цели:': 'Goals:', 'неизвестная функция': 'unknown function',

  // ---------- Ещё ----------
  'Цели и норма': 'Goals & targets', 'Вес тела': 'Body weight', 'Рецепты': 'Recipes', 'Настройки': 'Settings', 'нужен ключ Gemini': 'needs a Gemini key',
  'Резервная копия': 'Backup', 'Оценить фото еды': 'Estimate a meal photo', 'экспериментально': 'experimental',
  'данные хранятся только на этом телефоне': 'data stays on this phone only',
  'Минимум движения': 'Sedentary', 'тренировки в неделю': 'workouts a week', 'тренировок в неделю': 'workouts a week',
  'Тяжёлый физический труд + спорт': 'Hard physical work + sport', 'Похудение (−15%)': 'Weight loss (−15%)', 'Поддержание': 'Maintenance',
  'Набор массы (+10%)': 'Bulking (+10%)', 'Пол': 'Sex', 'Мужской': 'Male', 'Женский': 'Female', 'Возраст': 'Age', 'Рост, см': 'Height, cm',
  'Вес, кг': 'Weight, kg', 'Активность': 'Activity', 'Задача': 'Goal', 'Базовый обмен': 'BMR', 'ккал × активность =': 'kcal × activity =',
  'ккал на поддержание': 'kcal for maintenance', 'По формуле:': 'By formula:', 'Подставить в цели': 'Use as goals',
  'Цели на день (можно править)': 'Daily goals (editable)', 'БЖУ дают': 'Macros give', 'ккал, а цель': 'kcal, but the target is',
  'Цели сохранены': 'Goals saved', 'Лучше взвешиваться утром натощак.': 'Best to weigh yourself in the morning before eating.',
  'Введите вес в кг': 'Enter weight in kg',
  'Соберите блюдо из продуктов и укажите вес готового блюда — КБЖУ на 100 г посчитается само, и рецепт появится в поиске.': 'Build a dish from foods and enter the cooked weight — macros per 100 g are calculated and the recipe shows up in search.',
  'на 100 г': 'per 100 g', 'на 100 г:': 'per 100 g:', 'Новый рецепт': 'New recipe', 'Рецепт': 'Recipe', 'Напр. Овсянка с бананом': 'E.g. Oatmeal with banana',
  'Ингредиенты': 'Ingredients', 'Пока пусто': 'Empty for now', 'Ингредиент': 'Ingredient', 'Вес готового блюда, г (сырые ингредиенты:': 'Cooked weight, g (raw ingredients:',
  'Всё блюдо:': 'Whole dish:', 'Сохранить рецепт': 'Save recipe', 'Удалить рецепт': 'Delete recipe', 'Добавьте ингредиенты': 'Add ingredients',
  'Рецепт сохранён': 'Recipe saved', 'Удалить рецепт «': 'Delete recipe «', 'Записи в дневнике останутся.': 'Diary entries will stay.',
  'фото': 'photo', 'вручную': 'manual', 'Сюда попадают продукты с фото этикеток, по штрих-коду и добавленные вручную.': 'Foods from label photos, barcodes and manual entry land here.',
  'Добавить продукт': 'Add food', 'Удалить продукт': 'Delete food', 'Изменить продукт': 'Edit food', 'Удалить «': 'Delete «',
  'из базы? Записи в дневнике останутся.': 'from the base? Diary entries will stay.',
  'попробует определить блюда и их вес по фото. Это': 'will try to identify dishes and their weight from a photo. This is',
  'очень приблизительно': 'very approximate', 'ошибка может быть 20–40%). Записи попадут в сегодняшний дневник с пометкой ≈.': 'the error can be 20–40%). Entries go to today’s diary marked ≈.',
  'Сфоткать тарелку': 'Snap your plate', 'Тема': 'Theme', 'Системная': 'System', 'Светлая': 'Light', 'Тёмная': 'Dark', 'Тренировки': 'Workouts',
  'Отдых между упражнениями, сек': 'Rest between exercises, sec', 'Ключ API': 'API key', 'Как получить ключ (бесплатно)': 'How to get a key (free)',
  'Откройте': 'Open', 'и войдите в Google-аккаунт.': 'and sign in to your Google account.', 'Скопируйте ключ и вставьте сюда.': 'Copy the key and paste it here.',
  'Ключ хранится только на этом телефоне и не попадает в резервную копию. На бесплатном тарифе Google может использовать запросы для улучшения моделей и есть лимиты в минуту/день.': 'The key is stored only on this phone and is not included in backups. On the free tier Google may use requests to improve its models, and there are per-minute/day limits.',
  'Модель': 'Model', 'выбрать автоматически': 'choose automatically', 'Передавать Тренеру мои данные': 'Share my data with the Coach',
  'Цель, вес, съеденное за сегодня, последние тренировки и пробежки — для персональных советов': 'Goal, weight, today’s food, recent workouts and runs — for personal advice',
  'Проверить ключ и загрузить модели': 'Check key and load models', 'Проверяю…': 'Checking…', 'рекомендуется)': 'recommended)',
  'Ключ работает. Доступно моделей:': 'Key works. Models available:',
  'Все данные хранятся только в этом приложении на телефоне. Периодически сохраняйте копию в «Файлы» или iCloud Drive — пригодится при смене телефона. Ключ Gemini в копию не попадает.': 'All data is stored only in this app on your phone. Save a copy to Files or iCloud Drive now and then — handy when you change phones. The Gemini key is not included.',
  'Сохранить копию': 'Save a copy', 'Восстановить из файла': 'Restore from file', 'Заменить все текущие данные данными из файла?': 'Replace all current data with the data from the file?',
  'пора сохранить': 'time to back up', 'дн. назад': 'd ago', 'Последняя копия:': 'Last backup:', 'Копия ещё не сохранялась': 'No backup saved yet',
  'Память на телефоне': 'Storage on phone', 'Дневник, тренировки и чаты': 'Diary, workouts & chats', 'Файлы в чатах': 'Chat files',
  'Очистить файлы из чатов': 'Clear chat files', 'Удалить оригиналы фото, видео и PDF из чатов? Текст переписки и превью останутся.': 'Delete original photos, videos and PDFs from chats? Messages and previews will stay.', 'Файлы очищены': 'Files cleared',
  'Данные восстановлены': 'Data restored', 'Не удалось сохранить данные:': 'Could not save data:', 'Это не резервная копия Workout Companion': 'This is not a Workout Companion backup',
  'Погас': 'Out', 'Искра': 'Spark', 'Огонёк': 'Flicker', 'Пламя': 'Flame', 'Жар': 'Blaze', 'Синее пламя': 'Blue flame', 'Звёздное пламя': 'Star flame',
  'день': 'day', 'дня': 'days', 'дней': 'days', 'подряд': 'in a row', 'Серия:': 'Streak:',
  'Сегодня записано — серия продолжается': 'Logged today — the streak goes on', 'Запишите еду сегодня, чтобы не потерять серию': 'Log food today to keep your streak',
  'Запишите еду, чтобы зажечь огонёк': 'Log food to light the flame', 'Лучшая серия': 'Best streak', 'Всего дней с записями': 'Total days logged',
  'До уровня «': 'To level «', 'ещё': 'more', 'Максимальный уровень — вы легенда!': 'Max level — you are a legend!', 'Последние 4 недели': 'Last 4 weeks',
  'Уровни огонька': 'Flame levels', 'от': 'from', 'День засчитывается, если в дневнике есть хотя бы одна запись.': 'A day counts if the diary has at least one entry.',
  'Язык': 'Language', 'Фон': 'Background', 'Однотонная': 'Solid', 'Цветная': 'Colorful',
  // ошибки Gemini
  'Добавьте ключ Gemini API в разделе «Ещё» → «Настройки»': 'Add a Gemini API key in «More» → «Settings»',
  'Ключ Gemini не подходит. Проверьте его в настройках.': 'The Gemini key is invalid. Check it in Settings.',
  'Лимит запросов Gemini исчерпан, попробуйте чуть позже.': 'Gemini request limit reached, try again a bit later.',
  'Gemini долго не отвечает, попробуйте ещё раз': 'Gemini is taking too long to reply, try again',
  'Нет связи с Gemini — проверьте интернет': 'No connection to Gemini — check your internet',
  'Дневной лимит бесплатного Gemini исчерпан — завтра снова заработает (или выберите другую модель в настройках).': 'Daily free Gemini limit reached — it will work again tomorrow (or pick another model in Settings).',
  'Слишком много запросов к Gemini подряд — подождите минуту.': 'Too many Gemini requests in a row — wait a minute.',
  'Gemini сейчас перегружен — попробуйте через минуту.': 'Gemini is overloaded right now — try again in a minute.',
  'Сбой на стороне Gemini': 'Gemini server error', '— попробуйте ещё раз.': '— try again.',
  '— попробуйте переформулировать': '— try rephrasing',
  'Gemini не дал ответа': 'Gemini gave no answer', 'Gemini вернул ответ в неожиданном формате, попробуйте ещё раз': 'Gemini replied in an unexpected format, try again',
  'Не удалось найти таблицу КБЖУ на фото. Попробуйте снять ближе и ровнее.': 'Could not find a nutrition table in the photo. Try shooting closer and straighter.',
  'Не удалось прочитать цифры КБЖУ': 'Could not read the nutrition numbers',

  // ---------- Группы мышц ----------
  'Грудь': 'Chest', 'Спина': 'Back', 'Ноги': 'Legs', 'Плечи': 'Shoulders', 'Бицепс': 'Biceps', 'Трицепс': 'Triceps', 'Предплечья': 'Forearms', 'Пресс': 'Abs',

  // ---------- Упражнения ----------
  'Жим штанги лёжа': 'Barbell bench press', 'Жим штанги на наклонной скамье': 'Incline barbell bench press', 'Жим гантелей лёжа': 'Dumbbell bench press',
  'Жим гантелей на наклонной скамье': 'Incline dumbbell press', 'Разводка гантелей': 'Dumbbell fly', 'Сведение в кроссовере': 'Cable crossover',
  'Отжимания на брусьях': 'Dips', 'Жим в тренажёре (грудь)': 'Machine chest press', 'Бабочка (пек-дек)': 'Pec deck',
  'Подтягивания': 'Pull-ups', 'Тяга верхнего блока': 'Lat pulldown', 'Тяга штанги в наклоне': 'Bent-over barbell row', 'Тяга гантели одной рукой': 'One-arm dumbbell row',
  'Тяга горизонтального блока': 'Seated cable row', 'Становая тяга': 'Deadlift', 'Тяга Т-грифа': 'T-bar row', 'Пуловер на блоке': 'Cable pullover', 'Гиперэкстензия': 'Back extension',
  'Приседания со штангой': 'Barbell squat', 'Фронтальные приседания': 'Front squat', 'Жим ногами': 'Leg press', 'Румынская тяга': 'Romanian deadlift',
  'Болгарские выпады': 'Bulgarian split squat', 'Выпады с гантелями': 'Dumbbell lunges', 'Разгибание ног': 'Leg extension', 'Сгибание ног лёжа': 'Lying leg curl',
  'Сгибание ног сидя': 'Seated leg curl', 'Подъём на носки стоя': 'Standing calf raise', 'Подъём на носки сидя': 'Seated calf raise', 'Ягодичный мост': 'Hip thrust',
  'Гакк-приседания': 'Hack squat', 'Жим штанги стоя': 'Overhead press', 'Жим гантелей сидя': 'Seated dumbbell press', 'Махи гантелями в стороны': 'Dumbbell lateral raise',
  'Махи в кроссовере в сторону': 'Cable lateral raise', 'Обратные разводки': 'Reverse fly', 'Тяга к лицу': 'Face pull', 'Тяга штанги к подбородку': 'Upright row',
  'Подъём штанги на бицепс': 'Barbell curl', 'Подъём гантелей на бицепс': 'Dumbbell curl', 'Молотки': 'Hammer curl', 'Подъём на бицепс на скамье Скотта': 'Preacher curl',
  'Сгибания на блоке': 'Cable curl', 'Разгибания на блоке': 'Triceps pushdown', 'Французский жим': 'Skull crusher', 'Жим узким хватом': 'Close-grip bench press',
  'Разгибание из-за головы': 'Overhead triceps extension', 'Отжимания от скамьи': 'Bench dips', 'Сгибания кистей со штангой': 'Barbell wrist curl',
  'Разгибания кистей со штангой': 'Barbell reverse wrist curl', 'Скручивания': 'Crunches', 'Подъём ног в висе': 'Hanging leg raise', 'Планка': 'Plank',
  'Скручивания на блоке': 'Cable crunch', 'Ролик': 'Ab wheel',
  // упражнения из программы
  'Жим гантелей на наклонной скамье 30°': 'Incline dumbbell press 30°', 'Тяга гантели одной рукой с упором в скамью': 'One-arm dumbbell row, bench-supported',
  'Жим в Смите лёжа': 'Smith machine bench press', 'Вертикальная тяга нейтральным хватом': 'Neutral-grip lat pulldown',
  'Подъём гантелей на бицепс с супинацией': 'Dumbbell curl with supination', 'Разгибание рук с канатом на блоке': 'Rope triceps pushdown',
  'Сгибания кистей на скамье ладонью вверх': 'Bench wrist curl, palms up', 'Разгибания кистей на скамье ладонью вниз': 'Bench reverse wrist curl, palms down',
  'Приседания в Смите (пятки на блинах) / маятниковый присед': 'Smith squat (heels on plates) / pendulum squat',
  'Жим ногами одной ногой (низкая стопа) / сплит-присед в Смите': 'Single-leg press (low foot) / Smith split squat',
  'Скручивания в тренажёре / на блоке': 'Machine / cable crunch', 'Вертикальная тяга широким хватом': 'Wide-grip lat pulldown',
  'Кроссовер / пэк-дэк': 'Cable crossover / pec deck', 'Махи в сторону на нижнем блоке': 'Low-cable lateral raise', 'Обратный пэк-дэк': 'Reverse pec deck',
  'Разгибание рук из-за головы на блоке': 'Overhead cable triceps extension', 'Сведение ног в тренажёре': 'Hip adduction machine',
  'Подъём на носки в жиме ногами': 'Calf raise on leg press', 'Подъём ног в упоре / висе': 'Captain’s chair / hanging leg raise',
};

// Названия продуктов, дни программы и заметки на экране не переводятся (остаются как есть);
// английские варианты нужны только для поиска по-английски. Упражнения берутся напрямую из D.
const NAMES = {
  // программа пользователя
  'Пн — Верх A': 'Mon — Upper A', 'Вт — Низ A': 'Tue — Lower A', 'Чт — Верх B': 'Thu — Upper B', 'Пт — Низ B': 'Fri — Lower B',
  'Грудь + толщина верха спины': 'Chest + upper-back thickness',
  'Квадрицепс + бицепс бедра. Разминка: 1–2 лёгких подхода сгибаний ног (40–50% рабочего веса, далеко от отказа) для разогрева коленей.': 'Quads + hamstrings. Warm-up: 1–2 light sets of leg curls (40–50% of working weight, far from failure) to warm up the knees.',
  'Квадрицепс + бицепс бедра': 'Quads + hamstrings',
  'Ширина спины + дельты + руки': 'Back width + delts + arms', 'Задняя цепь + приводящие': 'Posterior chain + adductors',
  'RIR 1–2, отдых 3–4 мин': 'RIR 1–2, rest 3–4 min', 'На руку. Локоть 45–60°, можно на блоке. RIR 1': 'Per arm. Elbow 45–60°, cable is fine. RIR 1',
  'Последний подход в отказ': 'Last set to failure', 'В отказ, 60–90 с перед разгибаниями': 'To failure, 60–90 s before extensions',
  'В отказ, 60–90 с перед бицепсом': 'To failure, 60–90 s before curls', '14–20 кг, в отказ, сразу к разгибаниям': '14–20 kg, to failure, straight to extensions',
  'Без рывков, в отказ': 'No jerking, to failure', 'На ногу. RIR 1': 'Per leg. RIR 1', 'В отказ, пауза 1–2 с внизу': 'To failure, 1–2 s pause at the bottom',
  'В отказ': 'To failure', 'RIR 1, отдых 2,5–3 мин': 'RIR 1, rest 2.5–3 min', 'К поясу или низу груди. RIR 1': 'To the waist or lower chest. RIR 1',
  'На руку, поочерёдно без пауз. Ролик на уровне кисти/бедра. Последние 2 в отказ': 'Per arm, alternating without pauses. Pulley at wrist/hip level. Last 2 to failure',
  'Задняя дельта, в отказ': 'Rear delts, to failure', 'В отказ, 60–90 с перед молотками': 'To failure, 60–90 s before hammer curls',
  'С лямками. RIR 1–2, отдых 3–4 мин': 'With straps. RIR 1–2, rest 3–4 min', 'Стопы чуть выше и шире. RIR 1–2': 'Feet slightly higher and wider. RIR 1–2',
  'Или лёжа. Последний подход в отказ': 'Or lying. Last set to failure', 'Пауза 1 с в растяжении. RIR 0–1': '1 s pause in the stretch. RIR 0–1',
  'Прямые ноги, пауза 1–2 с внизу, в отказ': 'Straight legs, 1–2 s pause at the bottom, to failure',
};
const FOOD_NAMES = {
  // ---------- Продукты ----------
  'Гречка (сухая)': 'Buckwheat (dry)', 'Гречка (варёная)': 'Buckwheat (cooked)', 'Рис белый (сухой)': 'White rice (dry)', 'Рис белый (варёный)': 'White rice (cooked)',
  'Рис бурый (сухой)': 'Brown rice (dry)', 'Овсяные хлопья': 'Rolled oats', 'Булгур (сухой)': 'Bulgur (dry)', 'Кускус (сухой)': 'Couscous (dry)', 'Пшено (сухое)': 'Millet (dry)',
  'Перловка (сухая)': 'Pearl barley (dry)', 'Макароны (сухие)': 'Pasta (dry)', 'Макароны (варёные)': 'Pasta (cooked)', 'Картофель (сырой)': 'Potato (raw)',
  'Картофель (варёный)': 'Potato (boiled)', 'Картофельное пюре': 'Mashed potatoes', 'Картофель фри': 'French fries', 'Батат': 'Sweet potato', 'Мюсли': 'Muesli',
  'Кукурузные хлопья': 'Corn flakes', 'Хлеб пшеничный': 'White bread', 'Хлеб ржаной': 'Rye bread', 'Хлеб цельнозерновой': 'Wholegrain bread', 'Rohlík (булочка)': 'Rohlík (bread roll)',
  'Лаваш тонкий': 'Thin lavash', 'Тортилья пшеничная': 'Wheat tortilla', 'Куриная грудка (сырая)': 'Chicken breast (raw)', 'Куриная грудка (готовая)': 'Chicken breast (cooked)',
  'Куриное бедро без кожи (сырое)': 'Chicken thigh, skinless (raw)', 'Куриное бедро с кожей (сырое)': 'Chicken thigh, skin-on (raw)', 'Индейка, грудка (сырая)': 'Turkey breast (raw)',
  'Говядина постная (сырая)': 'Lean beef (raw)', 'Говяжий фарш 15% (сырой)': 'Ground beef 15% (raw)', 'Свинина, вырезка (сырая)': 'Pork tenderloin (raw)',
  'Свиная шея (сырая)': 'Pork neck (raw)', 'Свиной фарш (сырой)': 'Ground pork (raw)', 'Сало': 'Salo (pork fat)', 'Бекон': 'Bacon', 'Ветчина': 'Ham',
  'Сосиски / párky': 'Sausages / párky', 'Колбаса варёная': 'Bologna sausage', 'Салями': 'Salami', 'Печень куриная (сырая)': 'Chicken liver (raw)',
  'Лосось (сырой)': 'Salmon (raw)', 'Тунец в собственном соку': 'Tuna in water', 'Треска (сырая)': 'Cod (raw)', 'Хек (сырой)': 'Hake (raw)', 'Скумбрия (сырая)': 'Mackerel (raw)',
  'Сельдь солёная': 'Salted herring', 'Креветки (варёные)': 'Shrimp (cooked)', 'Яйцо куриное (1 шт ≈ 55 г)': 'Egg (1 pc ≈ 55 g)', 'Яйцо куриное': 'Egg', 'Яичный белок': 'Egg white',
  'Молоко 1,5%': 'Milk 1.5%', 'Молоко 2,5%': 'Milk 2.5%', 'Молоко 3,5%': 'Milk 3.5%', 'Кефир 1%': 'Kefir 1%', 'Кефир 2,5%': 'Kefir 2.5%', 'Ряженка 4%': 'Ryazhenka 4%',
  'Йогурт греческий 0%': 'Greek yogurt 0%', 'Йогурт греческий 5%': 'Greek yogurt 5%', 'Йогурт натуральный 3%': 'Plain yogurt 3%',
  'Творог 0–1% / tvaroh nízkotučný': 'Cottage cheese 0–1% / tvaroh nízkotučný', 'Творог 5%': 'Cottage cheese 5%', 'Tvaroh polotučný': 'Tvaroh polotučný',
  'Творог 9%': 'Cottage cheese 9%', 'Сметана 15%': 'Sour cream 15%', 'Сливки 10%': 'Cream 10%', 'Сыр твёрдый (гауда)': 'Hard cheese (gouda)',
  'Eidam 30%': 'Edam 30%', 'Eidam 45%': 'Edam 45%', 'Моцарелла': 'Mozzarella', 'Hermelín (камамбер)': 'Hermelín (camembert)', 'Niva (сыр с плесенью)': 'Niva (blue cheese)',
  'Lučina (сливочный творожный сыр)': 'Lučina (cream cheese)', 'Брынза / фета': 'Brynza / feta', 'Сыр плавленый': 'Processed cheese', 'Масло сливочное 82%': 'Butter 82%',
  'Масло подсолнечное': 'Sunflower oil', 'Масло оливковое': 'Olive oil', 'Майонез': 'Mayonnaise', 'Кетчуп': 'Ketchup', 'Горчица': 'Mustard', 'Хумус': 'Hummus',
  'Огурец': 'Cucumber', 'Помидор': 'Tomato', 'Перец сладкий': 'Bell pepper', 'Морковь': 'Carrot', 'Капуста белокочанная': 'White cabbage', 'Квашеная капуста': 'Sauerkraut',
  'Брокколи': 'Broccoli', 'Лук репчатый': 'Onion', 'Свёкла (варёная)': 'Beetroot (cooked)', 'Кабачок': 'Zucchini', 'Шпинат': 'Spinach', 'Шампиньоны': 'Mushrooms',
  'Авокадо': 'Avocado', 'Фасоль консервированная': 'Canned beans', 'Нут (варёный)': 'Chickpeas (cooked)', 'Чечевица (сухая)': 'Lentils (dry)',
  'Горошек зелёный консерв.': 'Canned green peas', 'Кукуруза консервированная': 'Canned corn', 'Банан': 'Banana', 'Яблоко': 'Apple', 'Груша': 'Pear', 'Апельсин': 'Orange',
  'Мандарин': 'Tangerine', 'Киви': 'Kiwi', 'Виноград': 'Grapes', 'Клубника': 'Strawberries', 'Черника': 'Blueberries', 'Малина': 'Raspberries', 'Изюм': 'Raisins',
  'Финики': 'Dates', 'Грецкие орехи': 'Walnuts', 'Миндаль': 'Almonds', 'Арахис': 'Peanuts', 'Арахисовая паста': 'Peanut butter', 'Кешью': 'Cashews',
  'Семечки подсолнечника': 'Sunflower seeds', 'Мёд': 'Honey', 'Сахар': 'Sugar', 'Шоколад молочный': 'Milk chocolate', 'Шоколад тёмный 70%': 'Dark chocolate 70%',
  'Варенье / джем': 'Jam', 'Борщ': 'Borscht', 'Вареники с картофелем': 'Varenyky with potato', 'Вареники с творогом': 'Varenyky with cottage cheese', 'Пельмени': 'Pelmeni',
  'Голубцы': 'Cabbage rolls', 'Драники / деруны': 'Potato pancakes', 'Сырники': 'Syrnyky (cottage cheese pancakes)', 'Блины': 'Crepes', 'Котлета куриная': 'Chicken patty',
  'Котлета свиная': 'Pork patty', 'Оливье': 'Olivier salad', 'Knedlík houskový (кнедлик)': 'Knedlík houskový (bread dumpling)', 'Guláš (гуляш)': 'Guláš (goulash)',
  'Svíčková na smetaně (соус + мясо)': 'Svíčková na smetaně (sauce + meat)', 'Smažený sýr (жареный сыр)': 'Smažený sýr (fried cheese)', 'Řízek (шницель в панировке)': 'Řízek (breaded schnitzel)',
  'Bramborový salát': 'Bramborový salát (potato salad)', 'Пицца': 'Pizza', 'Шаурма / kebab': 'Shawarma / kebab', 'Кофе чёрный': 'Black coffee', 'Сок апельсиновый': 'Orange juice',
  'Кола': 'Cola', 'Пиво светлое': 'Lager beer', 'Сывороточный протеин': 'Whey protein', 'Гейнер': 'Mass gainer', 'Протеиновый батончик': 'Protein bar',
};

// Тексты, которые переводятся, только если занимают элемент целиком (буквы-сокращения)
const EXACT = { 'О': 'F', 'о': 'f', 'Б': 'P', 'Ж': 'F', 'У': 'C', 'г': 'g', 'с': 's', 'т': 't', 'шт': 'pc' };

// Тексты, которые на экране остаются как есть: названия продуктов, дни программы и заметки.
// Они идут в словарь как «перевод в самих себя», чтобы отдельные слова внутри не переводились.
const KEEP = ["14–20 кг, в отказ, сразу к разгибаниям", "RIR 0–1", "RIR 1", "RIR 1, отдых 2,5–3 мин", "RIR 1–2, отдых 3–4 мин", "Без рывков, в отказ", "В отказ", "В отказ, 60–90 с перед бицепсом", "В отказ, 60–90 с перед молотками", "В отказ, 60–90 с перед разгибаниями", "В отказ, пауза 1–2 с внизу", "Вт — Низ A", "Грудь + толщина верха спины", "Задняя дельта, в отказ", "Задняя цепь + приводящие", "Или лёжа. Последний подход в отказ", "К поясу или низу груди. RIR 1", "Квадрицепс + бицепс бедра", "Квадрицепс + бицепс бедра. Разминка: 1–2 лёгких подхода сгибаний ног (40–50% рабочего веса, далеко от отказа) для разогрева коленей.", "На ногу. RIR 1", "На руку, поочерёдно без пауз. Ролик на уровне кисти/бедра. Последние 2 в отказ", "На руку. Локоть 45–60°, можно на блоке. RIR 1", "Пауза 1 с в растяжении. RIR 0–1", "Пн — Верх A", "Последний подход в отказ", "Прямые ноги, пауза 1–2 с внизу, в отказ", "Пт — Низ B", "С лямками. RIR 1–2, отдых 3–4 мин", "Стопы чуть выше и шире. RIR 1–2", "Чт — Верх B", "Ширина спины + дельты + руки"];

const CYR = 'А-Яа-яЁё';
for (const k of [...KEEP, ...Object.keys(FOOD_NAMES)]) if (!(k in D)) D[k] = k;
const keys = Object.keys(D).sort((a, b) => b.length - a.length);
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
// граница слова проверяется только со стороны, где ключ начинается/кончается буквой («Искать «» + слово)
const L = new RegExp(`^[${CYR}]`), R = new RegExp(`[${CYR}]$`);
const RE = new RegExp(keys.map((k) => (L.test(k) ? `(?<![${CYR}])` : '') + escRe(k) + (R.test(k) ? `(?![${CYR}])` : '')).join('|'), 'g');
const LOOKUP = new Map(keys.map((k) => [k.replace(/\s+/g, ' '), D[k]]));
const HAS_CYR = new RegExp(`[${CYR}]`);

export function tr(s) {
  if (!isEn || !s || !HAS_CYR.test(s)) return s;
  const trimmed = s.trim();
  if (EXACT[trimmed]) return s.replace(trimmed, EXACT[trimmed]);
  // оригинальные тексты прячем на время замен, чтобы единицы («мин», «г») внутри них не переводились
  const kept = [];
  return s
    .replace(RE, (m) => {
      const t = LOOKUP.get(m.replace(/\s+/g, ' ')) ?? m;
      if (t !== m || !HAS_CYR.test(t)) return t;
      kept.push(t); return `\u0000${kept.length - 1}\u0000`;
    })
    // Б/Ж/У перед числом → P/F/C; единицы после числа
    .replace(new RegExp(`(?<![${CYR}])([БЖУ])(?=:|\\s*[\\d−-])`, 'g'), (m) => ({ Б: 'P', Ж: 'F', У: 'C' }[m]))
    .replace(new RegExp(`(\\d)(\\s?)(шт|г|с|т|ч|мин|м)(?![${CYR}])`, 'g'), (m, d, sp, u) => d + sp + ({ шт: 'pc', г: 'g', с: 's', т: 't', ч: 'h', мин: 'min', м: 'm' }[u]))
    .replace(/«/g, '“').replace(/»/g, '”')
    .replace(/\u0000(\d+)\u0000/g, (_, i) => kept[i]);
}

// Точный перевод названия (для поиска по-английски)
export function trName(s) { return (isEn && (NAMES[s] || FOOD_NAMES[s] || D[s])) || ''; }

const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
const SKIP = '.msg, [data-notr], script, style';

function translateAttr(el, a) {
  if (!el.hasAttribute(a)) return;
  const v = el.getAttribute(a), t = tr(v);
  if (t !== v) el.setAttribute(a, t);
}
function translateTree(root) {
  if (root.nodeType === 3) { translateText(root); return; }
  if (root.nodeType !== 1 || root.closest?.(SKIP)) return;
  for (const a of ATTRS) translateAttr(root, a);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) => (n.nodeType === 1 && n.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let n;
  while ((n = w.nextNode())) {
    if (n.nodeType === 3) translateText(n);
    else for (const a of ATTRS) translateAttr(n, a);
  }
}
function translateText(node) {
  const v = node.nodeValue;
  if (!HAS_CYR.test(v) || node.parentElement?.closest(SKIP)) return;
  const t = tr(v);
  if (t !== v) node.nodeValue = t;
}

export function startI18n() {
  document.documentElement.lang = LANG;
  if (!isEn) return;
  translateTree(document.body);
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') translateText(m.target);
      else if (m.type === 'attributes') { if (!m.target.closest?.(SKIP)) translateAttr(m.target, m.attributeName); }
      else m.addedNodes.forEach(translateTree);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
