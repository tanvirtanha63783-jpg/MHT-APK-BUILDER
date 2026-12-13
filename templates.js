// Starter code for new projects and new pages.
function escapeXml(value) {
  return String(value ?? '').replace(/[<>&'"]/g, (c) => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;',
  }[c]));
}

function classNameForPage(baseName) {
  const words = baseName.split('_').filter(Boolean);
  return words.map((w) => w[0].toUpperCase() + w.slice(1)).join('') + 'Activity';
}

function defaultMainXml(appName) {
  return `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="vertical"
    android:gravity="center"
    android:padding="24dp"
    android:background="#050505">

    <TextView
        android:id="@+id/titleText"
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:text="Welcome to ${escapeXml(appName)}"
        android:textColor="#00FF88"
        android:textSize="22sp"
        android:layout_marginBottom="16dp" />

    <Button
        android:id="@+id/actionBtn"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:text="CLICK ME"
        android:background="#00FF88"
        android:textColor="#050505" />
</LinearLayout>
`;
}

function defaultMainActivity(packageName) {
  return `package ${packageName};

import android.os.Bundle;
import android.widget.Button;
import android.widget.TextView;
import android.widget.Toast;
import androidx.appcompat.app.AppCompatActivity;

public class MainActivity extends AppCompatActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.main);

        TextView titleText = findViewById(R.id.titleText);
        Button actionBtn = findViewById(R.id.actionBtn);

        actionBtn.setOnClickListener(v -> {
            titleText.setText("Compiled with MHT APK BUILDER PRO!");
            Toast.makeText(this, "Native Android APK Running!", Toast.LENGTH_SHORT).show();
        });
    }
}
`;
}

function starterLayoutXml(layoutName) {
  return `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="vertical"
    android:gravity="center"
    android:padding="20dp"
    android:background="#050505">

    <TextView
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:text="${escapeXml(layoutName)}"
        android:textColor="#FFFFFF"
        android:textSize="20sp" />
</LinearLayout>
`;
}

function starterActivityJava(packageName, className, layoutName) {
  return `package ${packageName};

import android.os.Bundle;
import androidx.appcompat.app.AppCompatActivity;

public class ${className} extends AppCompatActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.${layoutName});
    }
}
`;
}

module.exports = {
  escapeXml,
  classNameForPage,
  defaultMainXml,
  defaultMainActivity,
  starterLayoutXml,
  starterActivityJava,
};
