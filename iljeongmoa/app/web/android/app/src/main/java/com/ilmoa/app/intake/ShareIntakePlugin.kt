package com.ilmoa.app.intake

import android.content.Intent
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.ilmoa.app.MainActivity
import java.util.UUID

/**
 * 공유 시트로 받은 글을 웹으로 한 번만 넘긴다(IN-8 방법 1, IN-1·IN-5와 같은 경로).
 * 원문은 이 객체의 메모리에만 있고 파일·로그에 남기지 않는다(PRV-2). take()/discard() 뒤 인텐트에서도 지운다.
 * 별도 권한·서비스를 쓰지 않는다.
 */
@CapacitorPlugin(name = "ShareIntake")
class ShareIntakePlugin : Plugin() {
    private var pending: JSObject? = null
    private val handledExtra = "com.ilmoa.app.intake.HANDLED"

    @Suppress("DEPRECATION")
    private fun read(intent: Intent?): JSObject? {
        intent ?: return null
        val restoredInitial = (activity as? MainActivity)?.isRestoredInitialIntent(intent) == true
        val route = ShareIntakeRules.route(intent.action, intent.type, intent.flags, restoredInitial, intent.getBooleanExtra(handledExtra, false))
        val items = JSArray()
        when (route) {
            ShareIntakeRules.Route.NONE -> return null
            ShareIntakeRules.Route.TEXT -> items.put(text(intent.type, ShareIntakeRules.compose(intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT), intent.getCharSequenceExtra(Intent.EXTRA_TEXT))))
            ShareIntakeRules.Route.MULTIPLE_TEXT -> intent.getCharSequenceArrayListExtra(Intent.EXTRA_TEXT).orEmpty()
                .forEach { items.put(text(intent.type, ShareIntakeRules.limit(it?.toString() ?: ""))) }
            // URI를 열지도, 웹에 넘기지도 않는다. 웹이 "사진은 아직 받지 않아요"로 거절한다.
            ShareIntakeRules.Route.IMAGE -> items.put(JSObject().put("type", "image").put("mime", intent.type))
        }
        // 같은 Intent 객체가 다시 전달되어도 새 세션을 만들지 않는다. 표식에는 원문이 없다.
        intent.putExtra(handledExtra, true)
        return JSObject().put("status", "ok").put("inputSessionId", UUID.randomUUID().toString())
            .put("receivedAt", System.currentTimeMillis()).put("items", items)
    }
    private fun text(mime: String?, value: String) = JSObject().put("type", "text").put("mime", mime ?: "text/plain").put("text", value)

    /** 받은 원문을 인텐트에서 지운다. 같은 인텐트로 다시 가져오지 않는다. */
    private fun clearIntent() {
        val current = activity?.intent ?: return
        if (ShareIntakeRules.route(current.action, current.type, 0) == ShareIntakeRules.Route.NONE) return
        activity.intent = Intent(current).setAction(Intent.ACTION_MAIN).setType(null).apply {
            removeExtra(Intent.EXTRA_TEXT); removeExtra(Intent.EXTRA_SUBJECT); removeExtra(Intent.EXTRA_STREAM)
        }
    }

    @PluginMethod fun take(call: PluginCall) {
        val got = pending ?: read(activity?.intent)
        pending = null
        clearIntent()
        call.resolve(got ?: JSObject().put("status", "none"))
    }

    @PluginMethod fun discard(call: PluginCall) {
        val id = call.getString("inputSessionId")
        if (ShareIntakeRules.matchesSession(pending?.getString("inputSessionId"), id)) {
            pending = null
            clearIntent()
        }
        call.resolve(JSObject())
    }

    override fun handleOnNewIntent(intent: Intent) {
        val got = read(intent) ?: return
        pending = got
        notifyListeners("shared", JSObject())
    }
}
