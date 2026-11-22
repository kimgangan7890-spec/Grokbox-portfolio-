package com.ilmoa.app.departure

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

/** PRD_v3 12.6·12.7-6: 기존 출발 위젯의 지원 종료 문구. 홈 화면 표시와 누르기는 실기기 확인 필요. */
class RetiredWidgetTextTest {
    @Test fun retiredTextMatchesSpecAndHasNoDepartureWord() {
        assertEquals("더 이상 지원하지 않아요", DepartureWidget.RETIRED_MESSAGE)
        assertEquals("눌러서 일정 위젯 추가", DepartureWidget.RETIRED_FOOTER)
        for (t in listOf(DepartureWidget.RETIRED_HEADER, DepartureWidget.RETIRED_MESSAGE, DepartureWidget.RETIRED_FOOTER)) {
            assertFalse(t, t.contains("출발"))
        }
    }
}
