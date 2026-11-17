package com.ilmoa.app.intake

/**
 * IN-8 방법 1(공유하기)·IN-1·IN-5 공유 수신 판정(순수). Android 객체 없이 JVM 테스트한다.
 * TODO(DQ-69): 방법 1만. 화면 캡처·오버레이·접근성은 만들지 않는다. 알림 읽기와 무관(C52).
 */
object ShareIntakeRules {
    const val ACTION_SEND = "android.intent.action.SEND"
    const val ACTION_SEND_MULTIPLE = "android.intent.action.SEND_MULTIPLE"
    /** Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY */
    const val FLAG_FROM_HISTORY = 0x00100000
    /** TODO(DQ-74): 메모리 보호용 수신 상한(임시). 웹이 4,000자로 다시 자르고 잘림을 안내한다. */
    const val MAX_RAW_CHARS = 20_000

    enum class Route { TEXT, MULTIPLE_TEXT, IMAGE, NONE }

    /**
     * 최근 앱 목록에서 다시 연 경우(프로세스 중단 뒤 포함) 예전 공유 인텐트가 다시 오므로 받지 않는다.
     * 이미 정리한 원문이 새 세션으로 되살아나지 않게 한다(2.7 화면/앱 종료 행).
     */
    fun route(action: String?, mime: String?, flags: Int, restoredInitial: Boolean = false, alreadyHandled: Boolean = false): Route {
        if (flags and FLAG_FROM_HISTORY != 0 || restoredInitial || alreadyHandled) return Route.NONE
        val type = mime?.lowercase() ?: return Route.NONE
        return when {
            action == ACTION_SEND && type.startsWith("text/") -> Route.TEXT
            action == ACTION_SEND_MULTIPLE && type.startsWith("text/") -> Route.MULTIPLE_TEXT
            // TODO(DQ-74): 이미지 공유 계약 없음. 매니페스트에 선언하지 않았고, 와도 웹이 거절 안내한다(URI는 읽지 않음).
            (action == ACTION_SEND || action == ACTION_SEND_MULTIPLE) && type.startsWith("image/") -> Route.IMAGE
            else -> Route.NONE
        }
    }

    /** 이전 세션 정리가 그 사이 도착한 새 공유를 비우지 않게 한다. */
    fun matchesSession(pendingId: String?, requestedId: String?): Boolean = pendingId != null && pendingId == requestedId

    /** 메일 공유(IN-5)의 제목을 본문 앞에 붙인다. 본문에 이미 있으면 붙이지 않는다. */
    fun compose(subject: CharSequence?, text: CharSequence?): String {
        val body = text?.toString() ?: ""
        val subj = subject?.toString()?.trim().orEmpty()
        val joined = if (subj.isEmpty() || body.contains(subj)) body else "$subj\n$body"
        return limit(joined)
    }

    fun limit(text: String): String {
        if (text.codePointCount(0, text.length) <= MAX_RAW_CHARS) return text
        return text.substring(0, text.offsetByCodePoints(0, MAX_RAW_CHARS))
    }
}
