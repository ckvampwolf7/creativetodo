package com.nicholas.creativetodo;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(QuickAddPlugin.class);
        // 시스템이 앱을 종료했다가 다시 만든 경우 처음 받은 요청을 또 처리하지 않는다.
        if (savedInstanceState != null && getIntent() != null) {
            getIntent().putExtra(QuickAddPlugin.EXTRA_CONSUMED, true);
        }
        super.onCreate(savedInstanceState);
    }
}
