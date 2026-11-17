package com.ilmoa.app.intake

import com.ilmoa.app.intake.ShareIntakeRules.Route
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ShareIntakeRulesTest {
    private val send = ShareIntakeRules.ACTION_SEND
    private val multi = ShareIntakeRules.ACTION_SEND_MULTIPLE

    @Test fun plainTextShareIsReceived() {
        assertEquals(Route.TEXT, ShareIntakeRules.route(send, "text/plain", 0))
        assertEquals(Route.TEXT, ShareIntakeRules.route(send, "TEXT/PLAIN", 0))
        assertEquals(Route.MULTIPLE_TEXT, ShareIntakeRules.route(multi, "text/plain", 0))
    }

    @Test fun relaunchFromRecentsAfterProcessDeathDoesNotRestoreOldShare() {
        assertEquals(Route.NONE, ShareIntakeRules.route(send, "text/plain", ShareIntakeRules.FLAG_FROM_HISTORY))
        assertEquals(Route.NONE, ShareIntakeRules.route(send, "text/plain", ShareIntakeRules.FLAG_FROM_HISTORY or 0x10000000))
    }

    @Test fun restoredInitialShareAndSameIntentRedeliveryAreIgnored() {
        assertEquals(Route.NONE, ShareIntakeRules.route(send, "text/plain", 0, restoredInitial = true))
        assertEquals(Route.NONE, ShareIntakeRules.route(send, "text/plain", 0, alreadyHandled = true))
        assertEquals(Route.TEXT, ShareIntakeRules.route(send, "text/plain", 0)) // 새 공유는 받는다
    }

    @Test fun oldSessionCleanupCannotClearNewPendingShare() {
        assertFalse(ShareIntakeRules.matchesSession("new", "old"))
        assertFalse(ShareIntakeRules.matchesSession("new", null))
        assertTrue(ShareIntakeRules.matchesSession("new", "new"))
    }

    @Test fun designFileAndLauncherIntentsAreNotText() {
        assertEquals(Route.NONE, ShareIntakeRules.route(send, "application/vnd.ilmoa.design", 0))
        assertEquals(Route.NONE, ShareIntakeRules.route("android.intent.action.MAIN", null, 0))
        assertEquals(Route.NONE, ShareIntakeRules.route("android.intent.action.VIEW", "text/plain", 0))
    }

    @Test fun imagesAreReportedNotRead() {
        assertEquals(Route.IMAGE, ShareIntakeRules.route(send, "image/jpeg", 0))
        assertEquals(Route.IMAGE, ShareIntakeRules.route(multi, "image/*", 0))
    }

    @Test fun mailSubjectIsPrependedOnce() {
        assertEquals("회의 안내\n내일 3시", ShareIntakeRules.compose("회의 안내", "내일 3시"))
        assertEquals("회의 안내 내일 3시", ShareIntakeRules.compose("회의 안내", "회의 안내 내일 3시"))
        assertEquals("내일 3시", ShareIntakeRules.compose(null, "내일 3시"))
        assertEquals("", ShareIntakeRules.compose(null, null))
    }

    @Test fun rawTextIsCappedByCodePoints() {
        val emoji = "😀".repeat(ShareIntakeRules.MAX_RAW_CHARS + 5)
        val out = ShareIntakeRules.limit(emoji)
        assertEquals(ShareIntakeRules.MAX_RAW_CHARS, out.codePointCount(0, out.length))
    }
}
