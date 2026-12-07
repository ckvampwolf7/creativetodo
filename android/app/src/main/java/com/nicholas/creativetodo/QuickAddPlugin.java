package com.nicholas.creativetodo;

import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 앱 아이콘 바로가기(빠른 추가)와 공유 메뉴로 들어온 요청을 화면 코드에 전달한다.
 * 같은 요청이 화면 회전·앱 재생성·최근 앱에서 다시 열기로 두 번 처리되지 않도록 한 번 꺼내면 표시해 둔다.
 */
@CapacitorPlugin(name = "QuickAdd")
public class QuickAddPlugin extends Plugin {

    static final String ACTION_QUICK_ADD = "com.nicholas.creativetodo.QUICK_ADD";
    static final String EXTRA_CONSUMED = "com.nicholas.creativetodo.CONSUMED";

    private JSObject pending;

    @Override
    public void load() {
        pending = consume(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        JSObject data = consume(intent);
        if (data == null) return;
        if (hasListeners("intent")) {
            notifyListeners("intent", data);
        } else {
            pending = data;
        }
    }

    @PluginMethod
    public void getPending(PluginCall call) {
        JSObject ret = new JSObject();
        if (pending != null) {
            ret.put("intent", pending);
            pending = null;
        }
        call.resolve(ret);
    }

    static JSObject consume(Intent intent) {
        if (intent == null) return null;
        if (intent.getBooleanExtra(EXTRA_CONSUMED, false)) return null;
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return null;
        JSObject data = null;
        String action = intent.getAction();
        if (ACTION_QUICK_ADD.equals(action)) {
            data = new JSObject();
            data.put("action", "quickAdd");
        } else if (Intent.ACTION_SEND.equals(action) && "text/plain".equals(intent.getType())) {
            CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            if (text != null || subject != null) {
                data = new JSObject();
                data.put("action", "share");
                data.put("text", text != null ? text.toString() : "");
                if (subject != null) data.put("subject", subject);
            }
        }
        if (data != null) intent.putExtra(EXTRA_CONSUMED, true);
        return data;
    }
}
